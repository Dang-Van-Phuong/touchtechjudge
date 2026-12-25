from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncGenerator
from datetime import datetime, timezone
from typing import Any

import redis.asyncio as aioredis

from app.config import get_settings

settings = get_settings()
EVENTS_CHANNEL = "ttj:events"


async def publish_event(event_type: str, data: dict[str, Any]) -> None:
    payload = {
        "type": event_type,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "data": data,
    }
    try:
        client = aioredis.from_url(settings.redis_url, decode_responses=True)
        await client.publish(EVENTS_CHANNEL, json.dumps(payload, ensure_ascii=False))
        await client.aclose()
    except Exception:
        # Never break core API flow if pubsub is temporarily unreachable
        pass


async def subscribe_events(contest_id: str | None = None) -> AsyncGenerator[str, None]:
    client = aioredis.from_url(settings.redis_url, decode_responses=True)
    pubsub = client.pubsub()
    await pubsub.subscribe(EVENTS_CHANNEL)
    try:
        yield f"event: connected\ndata: {json.dumps({'status': 'ok'})}\n\n"
        while True:
            message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
            if message and message.get("type") == "message":
                raw = message.get("data", "{}")
                try:
                    parsed = json.loads(raw)
                    if contest_id and parsed.get("data", {}).get("contest_id"):
                        if parsed["data"]["contest_id"] != contest_id:
                            continue
                    yield f"event: {parsed.get('type', 'update')}\ndata: {raw}\n\n"
                except Exception:
                    continue
            else:
                yield ": keepalive\n\n"
                await asyncio.sleep(0.5)
    finally:
        await pubsub.unsubscribe(EVENTS_CHANNEL)
        await pubsub.aclose()
        await client.aclose()
