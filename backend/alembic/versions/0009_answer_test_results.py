"""Coding answers: store test cases passed

Revision ID: 0009_answer_test_results
Revises: 0008_app_settings
Create Date: 2026-12-21 09:30:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '0009_answer_test_results'
down_revision: Union[str, None] = '0008_app_settings'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    cols = {c["name"] for c in inspector.get_columns("answers")}
    if "testResults_json" not in cols:
        op.add_column("answers", sa.Column("testResults_json", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("answers", "testResults_json")
