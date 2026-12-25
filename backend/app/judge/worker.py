from __future__ import annotations

import asyncio
import json
import logging
import os
import signal
import socket
import uuid
from datetime import datetime, timezone

import redis.asyncio as aioredis
from sqlalchemy import select

from app.config import get_settings
from app.database import AsyncSessionLocal
from app.judge.engine import judge_submission
from app.judge.sandbox import is_bwrap_available
from app.models.submission import JudgeWorkerNode, Submission
from app.services.queue import CANCELLED_SET, PAUSE_KEY, QUEUE_KEY, WORKERS_HASH

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [%(name)s] %(message)s",
)
logger = logging.getLogger("touchtechjudge.worker")
settings = get_settings()


class JudgeWorker:
    def __init__(self, worker_id: str | None = None) -> None:
        self.hostname = socket.gethostname()
        self.worker_id = worker_id or f"worker-{self.hostname}-{uuid.uuid4().hex[:6]}"
        self.running = True
        self.status = "online"
        self.current_job_id: str | None = None
        self.jobs_completed = 0
        self.jobs_failed = 0
        self.cpu_count = os.cpu_count() or 1
        self.sandbox_mode = "bwrap" if is_bwrap_available() else "restricted"

    async def _publish_heartbeat(self, redis_client: aioredis.Redis) -> None:
        now = datetime.now(timezone.utc)
        payload = {
            "worker_id": self.worker_id,
            "hostname": self.hostname,
            "status": self.status,
            "current_job_id": self.current_job_id,
            "jobs_completed": self.jobs_completed,
            "jobs_failed": self.jobs_failed,
            "cpu_count": self.cpu_count,
            "sandbox_mode": self.sandbox_mode,
            "last_heartbeat": now.isoformat(),
            "heartbeat_ts": now.timestamp(),
        }
        await redis_client.hset(WORKERS_HASH, self.worker_id, json.dumps(payload))
        try:
            async with AsyncSessionLocal() as db:
                node = (
                    await db.execute(select(JudgeWorkerNode).where(JudgeWorkerNode.worker_id == self.worker_id))
                ).scalar_one_or_none()
                if not node:
                    node = JudgeWorkerNode(
                        worker_id=self.worker_id,
                        hostname=self.hostname,
                        cpu_count=self.cpu_count,
                        sandbox_mode=self.sandbox_mode,
                    )
                    db.add(node)
                node.status = self.status
                node.current_job_id = self.current_job_id
                node.jobs_completed = self.jobs_completed
                node.jobs_failed = self.jobs_failed
                node.last_heartbeat = now
                await db.commit()
        except Exception as exc:
            logger.warning("Heartbeat DB sync failed: %s", exc)

    async def _heartbeat_loop(self, redis_client: aioredis.Redis) -> None:
        while self.running:
            try:
                await self._publish_heartbeat(redis_client)
            except Exception as exc:
                logger.warning("Heartbeat Redis failed: %s", exc)
            await asyncio.sleep(5)

    async def run(self) -> None:
        logger.info("Starting Judge Worker %s (sandbox=%s)", self.worker_id, self.sandbox_mode)
        redis_client = aioredis.from_url(settings.redis_url, decode_responses=True)
        hb_task = asyncio.create_task(self._heartbeat_loop(redis_client))
        try:
            while self.running:
                if await redis_client.get(PAUSE_KEY):
                    self.status = "paused"
                    await asyncio.sleep(1.0)
                    continue

                self.status = "online"
                item = await redis_client.blpop(QUEUE_KEY, timeout=2)
                if not item:
                    continue

                _, raw = item
                try:
                    job = json.loads(raw)
                except Exception:
                    continue

                sub_id = job.get("submission_id")
                reason = job.get("trigger_reason", "initial")
                if not sub_id:
                    continue

                # Respect cancellation
                if await redis_client.sismember(CANCELLED_SET, sub_id):
                    await redis_client.srem(CANCELLED_SET, sub_id)
                    async with AsyncSessionLocal() as db:
                        sub = (await db.execute(select(Submission).where(Submission.id == sub_id))).scalar_one_or_none()
                        if sub and sub.status in ("Pending", "Judging"):
                            sub.status = "Cancelled"
                            await db.commit()
                    continue

                self.status = "busy"
                self.current_job_id = sub_id
                await self._publish_heartbeat(redis_client)
                logger.info("[%s] Judging submission %s (reason=%s)", self.worker_id, sub_id, reason)

                try:
                    async with AsyncSessionLocal() as db:
                        run = await judge_submission(
                            db,
                            sub_id,
                            worker_id=self.worker_id,
                            trigger_reason=reason,
                        )
                    self.jobs_completed += 1
                    logger.info(
                        "[%s] Finished %s -> %s (%.2f/%.2f)",
                        self.worker_id,
                        sub_id,
                        run.verdict,
                        run.score,
                        run.max_score,
                    )
                except Exception as exc:
                    self.jobs_failed += 1
                    logger.exception("[%s] Error judging %s: %s", self.worker_id, sub_id, exc)
                finally:
                    self.current_job_id = None
                    self.status = "online"
                    await self._publish_heartbeat(redis_client)
        finally:
            self.running = False
            self.status = "offline"
            hb_task.cancel()
            try:
                await self._publish_heartbeat(redis_client)
            except Exception:
                pass
            await redis_client.aclose()


def main() -> None:
    worker_id = os.getenv("WORKER_ID")
    worker = JudgeWorker(worker_id=worker_id)
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

    def _stop(*_args: object) -> None:
        logger.info("Received shutdown signal, stopping worker %s...", worker.worker_id)
        worker.running = False

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, _stop)
        except NotImplementedError:
            pass

    try:
        loop.run_until_complete(worker.run())
    finally:
        loop.close()


if __name__ == "__main__":
    main()
