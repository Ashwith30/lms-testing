#!/bin/sh
set -e

echo "[Backend] Ensuring base schema exists..."
# Don't let a busy database stop the server from starting: the schema is already in place on live.
timeout 40 python -c "import models; from database import engine; models.Base.metadata.create_all(bind=engine)" || echo "[Backend] create_all skipped (database busy)"

echo "[Backend] Running Alembic migrations..."
timeout 40 alembic upgrade head || echo "[Backend] Alembic skipped (database busy)"

timeout 20 python reset_admin.py || echo "[Backend] Admin reset skipped (error)"

echo "[Backend] Starting Uvicorn on port ${PORT:-8080}..."
exec uvicorn main:app --host 0.0.0.0 --port "${PORT:-8080}"
