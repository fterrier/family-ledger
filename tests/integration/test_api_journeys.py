from __future__ import annotations

from decimal import Decimal

import pytest
from api_helpers import (
    create_account,
    create_balance_assertion,
    create_commodity,
    create_transaction,
)
from fastapi.testclient import TestClient

pytestmark = pytest.mark.integration


def test_create_account_transaction_balance_assertion(
    integration_client: TestClient,
) -> None:
    create_commodity(integration_client, "CHF")
    checking = create_account(integration_client, "Assets:Bank:Checking")
    food = create_account(integration_client, "Expenses:Food")

    create_transaction(
        integration_client,
        "2026-01-15",
        postings=[
            {"account": checking["name"], "units": {"amount": "-100.00", "symbol": "CHF"}},
            {"account": food["name"], "units": {"amount": "100.00", "symbol": "CHF"}},
        ],
        payee="Migros",
        narration="Weekly groceries",
    )

    response = integration_client.get("/transactions")
    assert response.status_code == 200
    transactions = response.json()["transactions"]
    assert len(transactions) == 1
    assert transactions[0]["payee"] == "Migros"

    create_balance_assertion(integration_client, checking["name"], "2026-01-16", "-100.00", "CHF")

    response = integration_client.get("/balanceAssertions")
    assert response.status_code == 200
    assertions = response.json()["balance_assertions"]
    assert len(assertions) == 1
    assert assertions[0]["amount"]["amount"] == "-100.00"


def test_tests_are_isolated_from_each_other(
    integration_client: TestClient,
) -> None:
    response = integration_client.get("/transactions")
    assert response.status_code == 200
    assert response.json()["transactions"] == []


def test_duplicate_commodity_returns_conflict(
    integration_client: TestClient,
) -> None:
    create_commodity(integration_client, "USD")

    response = integration_client.post(
        "/commodities",
        json={"symbol": "USD"},
    )
    assert response.status_code == 409


def test_alembic_migrations_ran(
    integration_client: TestClient,
) -> None:
    response = integration_client.get("/healthz")
    assert response.status_code == 200


def test_transaction_etag_round_trips_and_changes_on_patch(
    integration_client: TestClient,
) -> None:
    # The etag is derived from a BigInteger version column in Postgres;
    # this exercises the real migrated column end-to-end.
    create_commodity(integration_client, "CHF")
    checking = create_account(integration_client, "Assets:Bank:Checking")
    food = create_account(integration_client, "Expenses:Food")

    created = create_transaction(
        integration_client,
        "2026-01-15",
        postings=[
            {"account": checking["name"], "units": {"amount": "-100.00", "symbol": "CHF"}},
            {"account": food["name"], "units": {"amount": "100.00", "symbol": "CHF"}},
        ],
    )

    assert isinstance(created["etag"], str)

    fetched = integration_client.get(f"/{created['name']}")
    assert fetched.json()["etag"] == created["etag"]

    patched = integration_client.patch(
        f"/{created['name']}",
        json={
            "transaction_date": "2026-01-15",
            "postings": [
                {"account": checking["name"], "units": {"amount": "-100.00", "symbol": "CHF"}},
                {"account": food["name"], "units": {"amount": "80.00", "symbol": "CHF"}},
            ],
        },
        params={"update_mask": "transaction_date,postings"},
    )

    assert patched.status_code == 200
    assert patched.json()["etag"] != created["etag"]


def test_accountless_posting_persists_through_real_migration(
    integration_client: TestClient,
) -> None:
    create_commodity(integration_client, "CHF")
    checking = create_account(integration_client, "Assets:Bank:Checking")

    created = create_transaction(
        integration_client,
        "2026-01-15",
        postings=[
            {"account": checking["name"], "units": {"amount": "-100.00", "symbol": "CHF"}},
            {"account": None, "units": {"amount": "100.00", "symbol": "CHF"}},
        ],
    )

    fetched = integration_client.get(f"/{created['name']}")
    assert fetched.status_code == 200
    accountless = fetched.json()["postings"][1]
    assert accountless["account"] is None
    assert accountless["account_name"] is None


def test_split_then_unsplit_round_trip_restores_original_state(
    integration_client: TestClient,
) -> None:
    # Split off part of a posting, then merge it straight back — the end
    # state (postings, narration, balance) must match the start state
    # exactly, proving :split and :unsplit are true inverses against a real
    # migrated Postgres schema (not just each half tested in isolation).
    create_commodity(integration_client, "CHF")
    checking = create_account(integration_client, "Assets:Bank:Checking")
    food = create_account(integration_client, "Expenses:Food")

    created = create_transaction(
        integration_client,
        "2026-01-15",
        postings=[
            {"account": checking["name"], "units": {"amount": "-84.25", "symbol": "CHF"}},
            {"account": food["name"], "units": {"amount": "84.25", "symbol": "CHF"}},
        ],
        payee="Migros",
        narration="Groceries",
    )
    original_postings = [
        {"account": p["account"], "units": p["units"]} for p in created["postings"]
    ]
    assert "issues" not in created

    split = integration_client.post(
        f"/{created['name']}:split",
        json={
            "posting_index": 1,
            "split_off_amount": "30.00",
            "etag": created["etag"],
        },
    )
    assert split.status_code == 200
    split_body = split.json()
    assert [p["units"]["amount"] for p in split_body["postings"]] == ["-84.25", "54.25", "30.00"]
    assert split_body["postings"][2]["account"] is None
    assert "issues" not in split_body

    unsplit = integration_client.post(
        f"/{created['name']}:unsplit",
        # No merge_into_index — the server auto-detects the sign/symbol/
        # cost/price-matching destination (the 54.25 posting).
        json={
            "posting_index": 2,
            "etag": split_body["etag"],
        },
    )
    assert unsplit.status_code == 200
    unsplit_body = unsplit.json()

    final_postings = [
        {"account": p["account"], "units": p["units"]} for p in unsplit_body["postings"]
    ]
    assert final_postings == original_postings
    assert unsplit_body["payee"] == created["payee"]
    assert unsplit_body["narration"] == created["narration"]
    assert "issues" not in unsplit_body


def test_stored_unbalanced_transaction_persists_and_gets_a_balancing_filler_posting(
    integration_client: TestClient,
) -> None:
    # persist_transaction (Phase 4) appends a real accountless filler
    # posting whenever the stored postings don't sum to zero — proving this
    # against a real migrated Postgres schema (not just the create-response
    # echo) is the point: the filler must survive a fresh reload, not just
    # appear in the immediate response.
    create_commodity(integration_client, "CHF")
    checking = create_account(integration_client, "Assets:Bank:Checking")

    created = create_transaction(
        integration_client,
        "2026-01-15",
        postings=[
            {"account": checking["name"], "units": {"amount": "-100.00", "symbol": "CHF"}},
        ],
    )
    assert "issues" not in created
    assert len(created["postings"]) == 2
    assert created["postings"][1]["account"] is None
    assert created["postings"][1]["units"] == {"amount": "100.00", "symbol": "CHF"}

    fetched = integration_client.get(f"/{created['name']}")
    assert fetched.status_code == 200
    body = fetched.json()
    assert len(body["postings"]) == 2
    assert body["postings"][1]["account"] is None
    assert body["postings"][1]["units"] == {"amount": "100.00", "symbol": "CHF"}


def test_merging_two_single_posting_transactions_drops_stale_fillers(
    integration_client: TestClient,
) -> None:
    # Each side's auto-filler (from create_transaction's persist_transaction
    # call) must NOT survive the merge verbatim — the merged result should
    # get exactly one fresh, consolidated filler for the combined accounted
    # total, not the two originals' individually-stale amounts carried
    # along unchanged. Proving this against a real migrated Postgres schema
    # (not just SQLite-backed unit tests) matters here specifically because
    # the fix also touches dialect-specific SQL (_check_source_ids_available
    # has separate Postgres/SQLite branches for the new multi-name exclude).
    create_commodity(integration_client, "CHF")
    checking = create_account(integration_client, "Assets:Bank:Checking")
    other = create_account(integration_client, "Assets:Bank:Other")

    first = create_transaction(
        integration_client,
        "2026-01-15",
        postings=[{"account": checking["name"], "units": {"amount": "-10.00", "symbol": "CHF"}}],
        source_native_ids=["bank:txn:1"],
    )
    second = create_transaction(
        integration_client,
        "2026-01-15",
        postings=[{"account": other["name"], "units": {"amount": "-5.00", "symbol": "CHF"}}],
        source_native_ids=["bank:txn:2"],
    )
    assert len(first["postings"]) == 2
    assert len(second["postings"]) == 2

    response = integration_client.post(
        "/transactions:merge",
        json={"primary_transaction": first["name"], "secondary_transaction": second["name"]},
    )
    assert response.status_code == 200
    merged = response.json()

    assert len(merged["postings"]) == 3
    accountless = [p for p in merged["postings"] if p["account"] is None]
    assert len(accountless) == 1
    assert Decimal(accountless[0]["units"]["amount"]) == Decimal("15.00")
    assert sum(Decimal(p["units"]["amount"]) for p in merged["postings"]) == 0

    # The merged transaction legitimately claims both originals'
    # source_native_ids — merge never deletes the originals, so this is
    # only possible because persist_transaction's uniqueness check is told
    # to ignore conflicts with primary/secondary specifically (real
    # conflicts with any *other* transaction must still be rejected — see
    # test_merge_secondary_source_id_blocks_reimport for that case).
    assert set(merged["import_metadata"]["source_native_ids"]) == {"bank:txn:1", "bank:txn:2"}


def test_unsplitting_an_accountless_posting_with_no_merge_target_is_a_no_op(
    integration_client: TestClient,
) -> None:
    # Removing a filler posting with no sign-matching merge target reopens
    # the gap it was covering — the very same persist_transaction call
    # re-synthesizes an equivalent filler, so the net stored state is
    # unchanged. Verified end-to-end against real Postgres, including that a
    # second fresh GET doesn't show any duplication.
    create_commodity(integration_client, "CHF")
    checking = create_account(integration_client, "Assets:Bank:Checking")

    created = create_transaction(
        integration_client,
        "2026-01-15",
        postings=[
            {"account": checking["name"], "units": {"amount": "-100.00", "symbol": "CHF"}},
        ],
    )
    assert len(created["postings"]) == 2
    assert created["postings"][1]["account"] is None

    unsplit = integration_client.post(
        f"/{created['name']}:unsplit",
        json={"posting_index": 1, "etag": created["etag"]},
    )
    assert unsplit.status_code == 200
    unsplit_body = unsplit.json()
    assert len(unsplit_body["postings"]) == 2
    assert unsplit_body["postings"][0]["units"]["amount"] == "-100.00"
    assert unsplit_body["postings"][1]["account"] is None
    assert unsplit_body["postings"][1]["units"] == {"amount": "100.00", "symbol": "CHF"}

    fetched = integration_client.get(f"/{created['name']}")
    assert fetched.status_code == 200
    body = fetched.json()
    assert len(body["postings"]) == 2
    assert body["postings"][1]["account"] is None
    assert body["postings"][1]["units"] == {"amount": "100.00", "symbol": "CHF"}


def test_conditional_writes_on_postgres(integration_client: TestClient) -> None:
    # check_etag locks the row (SELECT … FOR UPDATE), which only Postgres does.
    client = integration_client
    chf = create_commodity(client, "CHF")
    checking = create_account(client, "Assets:Bank:Checking")
    food = create_account(client, "Expenses:Food")

    stale = client.patch(
        f"/{chf['name']}",
        json={"symbol": "CHF", "ticker": "X", "etag": '"1"'},
        params={"update_mask": "ticker"},
    )
    assert stale.status_code == 409
    current = client.patch(
        f"/{chf['name']}",
        json={"symbol": "CHF", "ticker": "X", "etag": chf["etag"]},
        params={"update_mask": "ticker"},
    )
    assert current.status_code == 200
    assert current.json()["etag"] != chf["etag"]

    postings = [
        {"account": checking["name"], "units": {"amount": "-5.00", "symbol": "CHF"}},
        {"account": food["name"], "units": {"amount": "5.00", "symbol": "CHF"}},
    ]
    first = create_transaction(client, "2026-01-15", postings=postings)
    second = create_transaction(client, "2026-01-16", postings=postings)
    merged = client.post(
        "/transactions:merge",
        json={
            "primary_transaction": first["name"],
            "primary_etag": first["etag"],
            "secondary_transaction": second["name"],
            "secondary_etag": second["etag"],
        },
    )
    assert merged.status_code == 200, merged.text
    assert client.get(f"/{first['name']}").status_code == 404

    third = create_transaction(client, "2026-01-17", postings=postings)
    assert client.delete(f"/{third['name']}", params={"etag": '"1"'}).status_code == 409
    assert client.delete(f"/{third['name']}", params={"etag": third["etag"]}).status_code == 204


def test_validate_only_previews_an_edit_without_storing_it_on_postgres(
    integration_client: TestClient,
) -> None:
    # The preview locks the row for its etag check, then rolls everything
    # back. (The test session shares one connection, so this checks what is
    # stored, not the lock.)
    client = integration_client
    create_commodity(client, "CHF")
    checking = create_account(client, "Assets:Bank:Checking")
    food = create_account(client, "Expenses:Food")
    created = create_transaction(
        client,
        "2026-01-15",
        postings=[
            {"account": checking["name"], "units": {"amount": "-5.00", "symbol": "CHF"}},
            {"account": food["name"], "units": {"amount": "5.00", "symbol": "CHF"}},
        ],
    )

    preview = client.patch(
        f"/{created['name']}",
        json={
            "etag": created["etag"],
            "postings": [
                {"account": checking["name"], "units": {"amount": "-8.00", "symbol": "CHF"}},
                {"account": food["name"], "units": {"amount": "5.00", "symbol": "CHF"}},
            ],
        },
        params={"validate_only": "true"},
    )

    assert preview.status_code == 200, preview.text
    assert [p["units"]["amount"] for p in preview.json()["postings"]] == ["-8.00", "5.00", "3.00"]
    assert client.get(f"/{created['name']}").json() == created
    saved = client.patch(
        f"/{created['name']}",
        json={"payee": "Coop", "etag": created["etag"]},
    )
    assert saved.status_code == 200, saved.text
