"""a version (etag, update_time) on every mutable resource

Revision ID: 0016_versioned_resources
Revises: 0015_backfill_balance_fillers
Create Date: 2026-12-20 00:00:00
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0016_versioned_resources"
down_revision = "0015_backfill_balance_fillers"
branch_labels = None
depends_on = None

# Versions are epoch milliseconds (next_version() in models/ledger.py); existing
# rows start at the migration time.
NOW_MS = sa.text("(extract(epoch from now()) * 1000)::bigint")
NEW_TABLES = ["accounts", "commodities", "prices", "balance_assertions"]


def upgrade() -> None:
    for table in NEW_TABLES:
        op.add_column(
            table,
            sa.Column("updated_at", sa.BigInteger(), nullable=False, server_default=NOW_MS),
        )
        op.alter_column(table, "updated_at", server_default=None)
    # Transactions held epoch seconds before versions became milliseconds.
    op.execute("UPDATE transactions SET updated_at = updated_at * 1000 WHERE updated_at < 1e11")
    op.alter_column("transactions", "updated_at", server_default=None)
    op.alter_column(
        "attachments",
        "updated_at",
        type_=sa.BigInteger(),
        existing_type=sa.DateTime(),
        postgresql_using="(extract(epoch from updated_at) * 1000)::bigint",
    )


def downgrade() -> None:
    op.alter_column(
        "attachments",
        "updated_at",
        type_=sa.DateTime(),
        existing_type=sa.BigInteger(),
        postgresql_using="to_timestamp(updated_at / 1000.0) AT TIME ZONE 'UTC'",
    )
    for table in NEW_TABLES:
        op.drop_column(table, "updated_at")
