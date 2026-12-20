"""Exam day: open exam links (roll-number entry)

Revision ID: 0007_exam_links
Revises: 0006_exam_engine_sections_strikes
Create Date: 2026-12-20 18:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '0007_exam_links'
down_revision: Union[str, None] = '0006_exam_engine_sections_strikes'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "exam_links" in inspector.get_table_names():
        return
    op.create_table(
        "exam_links",
        sa.Column("code", sa.String(length=32), primary_key=True),
        sa.Column("scheduleId", sa.String(length=64), sa.ForeignKey("schedules.id", ondelete="CASCADE"), nullable=False),
        sa.Column("testId", sa.String(length=64), sa.ForeignKey("tests.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("batchLabel", sa.String(length=255), nullable=True),
        sa.Column("isOpen", sa.Boolean(), nullable=True),
        sa.Column("createdBy", sa.String(length=64), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("createdAt", sa.String(length=64), nullable=True),
    )
    op.create_index("ix_exam_links_code", "exam_links", ["code"])
    op.create_index("ix_exam_links_scheduleId", "exam_links", ["scheduleId"])
    op.create_index("ix_exam_links_testId", "exam_links", ["testId"])
    op.create_index("ix_exam_links_createdBy", "exam_links", ["createdBy"])


def downgrade() -> None:
    op.drop_table("exam_links")
