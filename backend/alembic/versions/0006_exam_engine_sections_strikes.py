"""Exam engine: test sections, per-student papers, server strikes, text answers

Revision ID: 0006_exam_engine_sections_strikes
Revises: 0005_enforce_multi_tenancy_and_scoping
Create Date: 2026-12-20 06:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '0006_exam_engine_sections_strikes'
down_revision: Union[str, None] = '0005_enforce_multi_tenancy_and_scoping'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


NEW_COLUMNS = {
    "questions": [
        sa.Column("answerKey_json", sa.Text(), nullable=True),
    ],
    "test_questions": [
        sa.Column("sectionId", sa.String(length=64), nullable=True),
    ],
    "attempts": [
        sa.Column("questionPlan_json", sa.Text(), nullable=True),
        sa.Column("currentSectionIndex", sa.Integer(), nullable=True, server_default="0"),
        sa.Column("sectionStartedAt", sa.String(length=64), nullable=True),
        sa.Column("strikes", sa.Integer(), nullable=True, server_default="0"),
        sa.Column("lastStrikeAt", sa.String(length=64), nullable=True),
        sa.Column("pausedAt", sa.String(length=64), nullable=True),
        sa.Column("pausedSeconds", sa.Integer(), nullable=True, server_default="0"),
        sa.Column("flagged", sa.Boolean(), nullable=True, server_default=sa.false()),
        sa.Column("flagReason", sa.Text(), nullable=True),
        sa.Column("reviewStatus", sa.String(length=50), nullable=True),
        sa.Column("reloadCount", sa.Integer(), nullable=True, server_default="0"),
        sa.Column("gradingStatus", sa.String(length=50), nullable=True),
    ],
    "answers": [
        sa.Column("marksAwarded", sa.Float(), nullable=True),
    ],
}


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    tables = set(inspector.get_table_names())

    if "test_sections" not in tables:
        op.create_table(
            "test_sections",
            sa.Column("id", sa.String(length=64), primary_key=True),
            sa.Column("testId", sa.String(length=64), sa.ForeignKey("tests.id", ondelete="CASCADE"), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("instructions", sa.Text(), nullable=True),
            sa.Column("orderIndex", sa.Integer(), nullable=True),
            sa.Column("durationMinutes", sa.Integer(), nullable=True),
            sa.Column("questionCount", sa.Integer(), nullable=True),
            sa.Column("marksPerQuestion", sa.Float(), nullable=True),
            sa.Column("negativeMarks", sa.Float(), nullable=True),
            sa.Column("shuffleQuestions", sa.Boolean(), nullable=True),
        )
        op.create_index("ix_test_sections_id", "test_sections", ["id"])
        op.create_index("ix_test_sections_testId", "test_sections", ["testId"])

    for table, columns in NEW_COLUMNS.items():
        if table not in tables:
            continue
        existing = {c["name"] for c in inspector.get_columns(table)}
        for col in columns:
            if col.name not in existing:
                op.add_column(table, col)

    indexes = {
        "test_questions": {i["name"] for i in inspector.get_indexes("test_questions")} if "test_questions" in tables else set(),
        "attempts": {i["name"] for i in inspector.get_indexes("attempts")} if "attempts" in tables else set(),
    }
    if "test_questions" in tables and "ix_test_questions_sectionId" not in indexes["test_questions"]:
        op.create_index("ix_test_questions_sectionId", "test_questions", ["sectionId"])
    if "attempts" in tables and "ix_attempts_flagged" not in indexes["attempts"]:
        op.create_index("ix_attempts_flagged", "attempts", ["flagged"])


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    tables = set(inspector.get_table_names())
    with op.batch_alter_table("attempts") as batch:
        existing = {c["name"] for c in inspector.get_columns("attempts")}
        if "ix_attempts_flagged" in {i["name"] for i in inspector.get_indexes("attempts")}:
            batch.drop_index("ix_attempts_flagged")
        for col in NEW_COLUMNS["attempts"]:
            if col.name in existing:
                batch.drop_column(col.name)
    for table in ("questions", "test_questions", "answers"):
        if table not in tables:
            continue
        existing = {c["name"] for c in inspector.get_columns(table)}
        with op.batch_alter_table(table) as batch:
            if table == "test_questions" and "ix_test_questions_sectionId" in {i["name"] for i in inspector.get_indexes(table)}:
                batch.drop_index("ix_test_questions_sectionId")
            for col in NEW_COLUMNS[table]:
                if col.name in existing:
                    batch.drop_column(col.name)
    if "test_sections" in tables:
        op.drop_table("test_sections")
