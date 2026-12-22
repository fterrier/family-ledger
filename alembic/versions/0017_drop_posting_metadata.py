"""postings have no entity_metadata: a posting is part of its transaction

Revision ID: 0017_drop_posting_metadata
Revises: 0016_versioned_resources
Create Date: 2026-12-22 00:00:00
"""

from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0017_drop_posting_metadata"
down_revision = "0016_versioned_resources"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_column("postings", "entity_metadata")


def downgrade() -> None:
    op.add_column(
        "postings",
        sa.Column(
            "entity_metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
    )
