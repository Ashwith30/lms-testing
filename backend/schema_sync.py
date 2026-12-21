"""
Adds the exam-engine columns to an existing database at startup.

`create_all` creates new tables but never adds columns to tables that already exist,
so a database made before this update would fail on the first query. Running
`alembic upgrade head` does the same job; this is a safety net for anyone who forgets.
"""
import logging

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

logger = logging.getLogger("lms.schema_sync")

# table -> [(column, SQL type and default)]
EXAM_ENGINE_COLUMNS = {
    "questions": [("answerKey_json", "TEXT")],
    "test_questions": [("sectionId", "VARCHAR(64)")],
    "attempts": [
        ("questionPlan_json", "TEXT"),
        ("currentSectionIndex", "INTEGER DEFAULT 0"),
        ("sectionStartedAt", "VARCHAR(64)"),
        ("strikes", "INTEGER DEFAULT 0"),
        ("lastStrikeAt", "VARCHAR(64)"),
        ("pausedAt", "VARCHAR(64)"),
        ("pausedSeconds", "INTEGER DEFAULT 0"),
        ("flagged", "BOOLEAN DEFAULT FALSE"),
        ("flagReason", "TEXT"),
        ("reviewStatus", "VARCHAR(50)"),
        ("reloadCount", "INTEGER DEFAULT 0"),
        ("gradingStatus", "VARCHAR(50)"),
    ],
    "answers": [("marksAwarded", "FLOAT"), ("testResults_json", "TEXT")],
}


def ensure_exam_engine_columns(engine: Engine) -> int:
    added = 0
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table, columns in EXAM_ENGINE_COLUMNS.items():
            if table not in tables:
                continue
            existing = {c["name"] for c in inspector.get_columns(table)}
            for name, ddl in columns:
                if name not in existing:
                    conn.execute(text(f'ALTER TABLE {table} ADD COLUMN "{name}" {ddl}'))
                    added += 1
    if added:
        logger.warning("Added %s missing exam-engine column(s). Run `alembic upgrade head` to record the migration.", added)
    return added
