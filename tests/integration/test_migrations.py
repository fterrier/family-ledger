"""Data migrations, run on a database of their own holding pre-migration rows."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from alembic.config import Config as AlembicConfig
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from testcontainers.postgres import PostgresContainer

from alembic import command as alembic_command
from family_ledger import config as config_module

pytestmark = pytest.mark.integration


@pytest.fixture
def migrate(monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[Engine, AlembicConfig]]:
    with PostgresContainer("postgres:17", driver="psycopg") as container:
        url = container.get_connection_url()
        monkeypatch.setenv("FAMILY_LEDGER_DATABASE_URL", url)
        config_module.get_settings.cache_clear()
        engine = create_engine(url)
        try:
            yield engine, AlembicConfig("alembic.ini")
        finally:
            engine.dispose()
            config_module.get_settings.cache_clear()


def test_0016_versions_existing_rows_in_milliseconds(migrate) -> None:
    engine, cfg = migrate
    alembic_command.upgrade(cfg, "0015_backfill_balance_fillers")
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO accounts (name, account_name, effective_start_date, entity_metadata)"
                " VALUES ('accounts/a', 'Assets:Bank', '2020-01-01', '{}');"
                "INSERT INTO transactions (name, transaction_date, entity_metadata,"
                " source_native_ids, tags, updated_at)"
                " VALUES ('transactions/t', '2026-01-01', '{}', '[]', '[]', 1760000000);"
                "INSERT INTO attachments (name, account_id, attachment_date, original_filename,"
                " status, storage_backend, storage_deadline_at, created_at, updated_at,"
                " entity_metadata, storage_metadata)"
                " SELECT 'attachments/x', id, '2026-01-01', 'a.pdf', 'stored', 'paperless',"
                " '2026-01-02', '2026-01-01', '2026-01-01 10:00:00', '{}', '{}' FROM accounts"
            )
        )

    alembic_command.upgrade(cfg, "head")

    with engine.connect() as conn:
        version = lambda table: conn.execute(text(f"SELECT updated_at FROM {table}")).scalar_one()  # noqa: E731
        assert version("transactions") == 1_760_000_000_000
        assert version("attachments") == 1_767_261_600_000  # 2026-01-01 10:00 UTC
        assert version("accounts") > 1_760_000_000_000

    alembic_command.downgrade(cfg, "0015_backfill_balance_fillers")
