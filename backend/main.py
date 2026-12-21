import asyncio
import logging
import os
import secrets
import sys
from contextlib import asynccontextmanager
from typing import Optional
from fastapi import FastAPI, Depends, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import models
from database import engine, get_db

from routers import (
    auth_router,
    users_router,
    organization_router,
    questions_router,
    tests_router,
    attempts_router,
    analytics_router,
    materials_router,
    notifications_router,
    exam_router,
    exam_day_router,
    code_router
)
import exam_engine
from database import SessionLocal

# Ensure models are created, and add columns introduced after a database was first made
from schema_sync import ensure_exam_engine_columns
try:
    models.Base.metadata.create_all(bind=engine)
    ensure_exam_engine_columns(engine)
except Exception as exc:  # a busy database must not stop the server from starting
    print(f"[Startup] Schema check skipped: {exc}")

logger = logging.getLogger("lms.sweeper")
SWEEP_INTERVAL_SECONDS = int(os.getenv("ATTEMPT_SWEEP_INTERVAL_SECONDS", "60"))


def _sweep_once() -> int:
    db = SessionLocal()
    try:
        return exam_engine.sweep_expired_attempts(db)
    finally:
        db.close()


async def _deadline_sweeper():
    """Auto-submit attempts whose time ran out while the student's browser was closed or offline."""
    while True:
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)
        try:
            closed = await asyncio.to_thread(_sweep_once)
            if closed:
                logger.info("Auto-submitted %s expired attempt(s)", closed)
        except Exception:
            logger.exception("Deadline sweeper run failed")


CODE_CHECK_INTERVAL_SECONDS = int(os.getenv("CODE_CHECK_INTERVAL_SECONDS", "20"))


def _code_check_once() -> int:
    import code_autocheck
    db = SessionLocal()
    try:
        return code_autocheck.run_batch(db)
    finally:
        db.close()


async def _code_checker():
    """Score submitted coding answers against hidden test cases, a few at a time."""
    while True:
        await asyncio.sleep(CODE_CHECK_INTERVAL_SECONDS)
        try:
            done = await asyncio.to_thread(_code_check_once)
            if done:
                logger.info("Checked %s coding answer(s)", done)
        except Exception:
            logger.exception("Coding answer check failed")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    tasks = []
    if os.getenv("DISABLE_ATTEMPT_SWEEPER", "").strip().lower() not in ("1", "true", "yes"):
        tasks.append(asyncio.create_task(_deadline_sweeper()))
        tasks.append(asyncio.create_task(_code_checker()))
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()


app = FastAPI(title="LMS API", version="2.0.0", lifespan=lifespan)
@app.get("/debug-check")
def debug_check():
    if os.getenv("ENVIRONMENT", "").strip().lower() == "production" or os.getenv("RENDER", "").strip().lower() == "true":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return {"message": "Updated main.py is running"}

# CORS Origin Configuration
DEFAULT_CORS_ORIGINS = (
    "https://lms-frontend.onrender.com,"
    "http://localhost:5173,"
    "http://localhost:3000,"
    "http://127.0.0.1:5173,"
    "http://127.0.0.1:3000,"
    "http://localhost:8000,"
    "http://127.0.0.1:8000"
)

def parse_cors_origins(origins_str: Optional[str] = None) -> list[str]:
    raw = origins_str if origins_str is not None else os.getenv("CORS_ORIGINS", "")
    if not raw or not raw.strip():
        raw = DEFAULT_CORS_ORIGINS

    parsed: list[str] = []
    for item in raw.split(","):
        cleaned = item.strip().rstrip("/")
        if not cleaned:
            continue
        # Security requirement: Never allow wildcard '*' when allow_credentials=True
        if cleaned == "*":
            continue
        if cleaned not in parsed:
            parsed.append(cleaned)

    # Fallback to safe defaults if only '*' or empty entries were provided
    if not parsed:
        for item in DEFAULT_CORS_ORIGINS.split(","):
            cleaned = item.strip().rstrip("/")
            if cleaned and cleaned not in parsed:
                parsed.append(cleaned)

    return parsed

origins = parse_cors_origins(os.getenv("CORS_ORIGINS"))
# The deploy workflow resets CORS_ORIGINS to the Cloud Run frontend URL only, so always allow the custom domain
for _origin in ("https://lms.phoneticedu.com", "https://www.lms.phoneticedu.com"):
    if _origin not in origins:
        origins.append(_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["*"],
    expose_headers=["Content-Type", "Authorization"],
    max_age=600,
)

# Include all modular routers
app.include_router(auth_router.router)
app.include_router(users_router.router)
app.include_router(organization_router.router)
app.include_router(questions_router.router)
app.include_router(tests_router.router)
app.include_router(attempts_router.router)
app.include_router(analytics_router.router)
app.include_router(materials_router.router)
app.include_router(notifications_router.router)
app.include_router(exam_router.router)
app.include_router(exam_day_router.router)
app.include_router(code_router.router)

@app.get("/health")
@app.get("/api/health")
async def health_check():
    return {"status": "ok", "timestamp": models.get_utc_now()}

@app.get("/api/admin-count-check")
def admin_count_check(
    x_admin_secret: Optional[str] = Header(None, alias="X-Admin-Check-Secret"),
    db: Session = Depends(get_db)
):
    expected_secret = os.getenv("ADMIN_CHECK_SECRET")

    if not expected_secret or not x_admin_secret or not secrets.compare_digest(x_admin_secret, expected_secret):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access forbidden: Invalid or unconfigured diagnostic secret"
        )
    
    admin_count = db.query(models.User).filter(models.User.role == "admin").count()
    return {"admin_count": admin_count}

