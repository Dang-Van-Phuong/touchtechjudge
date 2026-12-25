from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

import redis.asyncio as aioredis

from app.config import get_settings

settings = get_settings()

QUEUE_KEY = "ttj:judge_queue"
PAUSE_KEY = "ttj:queue_paused"
CANCELLED_SET = "ttj:cancelled_submissions"
WORKERS_HASH = "ttj:workers"


def _get_redis() -> aioredis.Redis:
    return aioredis.from_url(settings.redis_url, decode_responses=True)


async def enqueue_submission(
    submission_id: str,
    contest_id: str,
    trigger_reason: str = "initial",
    priority: int = 0,
) -> dict[str, Any]:
    r = _get_redis()
    try:
        # Remove from cancelled set if previously cancelled
        await r.srem(CANCELLED_SET, submission_id)
        payload = {
            "submission_id": submission_id,
            "contest_id": contest_id,
            "trigger_reason": trigger_reason,
            "enqueued_at": datetime.now(timezone.utc).isoformat(),
        }
        raw = json.dumps(payload)
        if priority > 0:
            await r.lpush(QUEUE_KEY, raw)
        else:
            await r.rpush(QUEUE_KEY, raw)
        qlen = await r.llen(QUEUE_KEY)
        return {"queued": True, "queue_length": qlen}
    finally:
        await r.aclose()


async def enqueue_batch(
    items: list[tuple[str, str]],
    trigger_reason: str = "rejudge",
) -> int:
    if not items:
        return 0
    r = _get_redis()
    try:
        pipe = r.pipeline()
        now = datetime.now(timezone.utc).isoformat()
        for sub_id, contest_id in items:
            pipe.srem(CANCELLED_SET, sub_id)
            pipe.rpush(
                QUEUE_KEY,
                json.dumps(
                    {
                        "submission_id": sub_id,
                        "contest_id": contest_id,
                        "trigger_reason": trigger_reason,
                        "enqueued_at": now,
                    }
                ),
            )
        await pipe.execute()
        return len(items)
    finally:
        await r.aclose()


async def set_queue_paused(paused: bool) -> bool:
    r = _get_redis()
    try:
        if paused:
            await r.set(PAUSE_KEY, "1")
        else:
            await r.delete(PAUSE_KEY)
        return paused
    finally:
        await r.aclose()


async def is_queue_paused() -> bool:
    r = _get_redis()
    try:
        return bool(await r.get(PAUSE_KEY))
    finally:
        await r.aclose()


async def cancel_contest_queue(contest_id: str, submission_ids: list[str] | None = None) -> int:
    r = _get_redis()
    try:
        items = await r.lrange(QUEUE_KEY, 0, -1)
        kept = []
        removed = 0
        target_set = set(submission_ids) if submission_ids else None
        for raw in items:
            try:
                job = json.loads(raw)
            except Exception:
                continue
            matches_contest = job.get("contest_id") == contest_id
            matches_sub = target_set is None or job.get("submission_id") in target_set
            if matches_contest and matches_sub:
                removed += 1
                await r.sadd(CANCELLED_SET, job["submission_id"])
            else:
                kept.append(raw)
        pipe = r.pipeline()
        pipe.delete(QUEUE_KEY)
        if kept:
            pipe.rpush(QUEUE_KEY, *kept)
        if submission_ids:
            for sid in submission_ids:
                pipe.sadd(CANCELLED_SET, sid)
        await pipe.execute()
        return removed
    finally:
        await r.aclose()


async def get_queue_status() -> dict[str, Any]:
    r = _get_redis()
    try:
        qlen = await r.llen(QUEUE_KEY)
        paused = bool(await r.get(PAUSE_KEY))
        raw_workers = await r.hgetall(WORKERS_HASH)
        workers = []
        now = datetime.now(timezone.utc).timestamp()
        for wid, raw in raw_workers.items():
            try:
                info = json.loads(raw)
                ts = info.get("heartbeat_ts", 0)
                if now - ts > 30:
                    info["status"] = "offline"
                workers.append(info)
            except Exception:
                continue
        online_workers = [w for w in workers if w.get("status") != "offline"]
        return {
            "queue_length": qlen,
            "is_paused": paused,
            "workers": workers,
            "online_workers": len(online_workers),
            "total_workers": len(workers),
        }
    except Exception as exc:
        return {
            "queue_length": 0,
            "is_paused": False,
            "workers": [],
            "online_workers": 0,
            "total_workers": 0,
            "error": str(exc),
        }
    finally:
        await r.aclose()
