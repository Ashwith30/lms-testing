#!/bin/sh
set -e

echo "[Backend] Ensuring base schema exists..."
python -c "import models; from database import engine; models.Base.metadata.create_all(bind=engine)"

echo "[Backend] Running Alembic migrations..."
alembic upgrade head

python reset_admin.py || echo "[Backend] Admin reset skipped (error)"

echo "[Backend] Starting Uvicorn on port ${PORT:-8080}..."
exec uvicorn main:app --host 0.0.0.0 --port "${PORT:-8080}"
