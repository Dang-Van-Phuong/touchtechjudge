from __future__ import annotations

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    announcements,
    auth,
    contestants,
    contests,
    dashboard,
    judge_ops,
    logs,
    problems,
    reports,
    scoreboard,
    settings as settings_api,
    submissions,
    testcases,
)
from app.config import get_settings
from app.core.seed import ensure_seed_data
from app.database import AsyncSessionLocal

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    async with AsyncSessionLocal() as db:
        await ensure_seed_data(db)
    yield


app = FastAPI(
    title="TouchTechJudge API",
    description="Hệ thống chấm bài lập trình tự động — TouchTechVN & TouchTechLab",
    version=settings.app_version,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.get("/api/health", tags=["Hệ thống"])
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "TouchTechJudge", "version": settings.app_version}


app.include_router(announcements.router)
app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(contests.router)
app.include_router(problems.router)
app.include_router(testcases.router)
app.include_router(contestants.router)
app.include_router(submissions.router)
app.include_router(judge_ops.router)
app.include_router(scoreboard.router)
app.include_router(reports.router)
app.include_router(logs.router)
app.include_router(settings_api.router)
