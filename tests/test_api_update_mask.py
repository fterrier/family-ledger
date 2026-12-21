"""update_mask is required on every PATCH endpoint and only the masked fields are written.

Without a mask a PATCH used to be a full replace, silently wiping fields the client didn't
send (e.g. a mobile edit dropping a transaction's import_metadata, which broke importer
dedup on the next re-import).
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest
from api_helpers import error_reason, make_client
from fastapi.testclient import TestClient

from family_ledger.importers.base import BaseImporter, ImportResult


class _FakeImporter(BaseImporter):
    name = "fake"
    display_name = "Fake Importer"

    def execute(self, ctx, files, config, settings=None) -> ImportResult:  # type: ignore[override]
        return ImportResult()


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr("family_ledger.importers.registry._importers", {"fake": _FakeImporter})
    return make_client()


def _path(name: str) -> str:
    # A resource name is its URL path (AIP-122).
    return "/" + name


def _post(client: TestClient, path: str, body: dict[str, Any]) -> dict[str, Any]:
    response = client.post(path, json=body)
    assert response.status_code == 201, response.text
    return response.json()


def _account(client: TestClient, account_name: str = "Assets:Bank:Checking") -> str:
    return _post(
        client,
        "/accounts",
        {"account_name": account_name, "effective_start_date": "2020-01-01"},
    )["name"]


def _commodity(client: TestClient, symbol: str) -> str:
    return _post(client, "/commodities", {"symbol": symbol})["name"]


# Each factory creates the resource and returns (resource name, request key, full body).
Factory = Callable[[TestClient], tuple[str, str, dict[str, Any]]]


def _make_account(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    body = {
        "account_name": "Assets:Bank:Savings",
        "effective_start_date": "2020-01-01",
        "entity_metadata": {"source": "bank"},
    }
    return _post(client, "/accounts", body)["name"], "account", body


def _make_commodity(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    body = {"symbol": "ABC", "ticker": "ABC.SW", "entity_metadata": {"source": "yahoo"}}
    return _post(client, "/commodities", body)["name"], "commodity", body


def _make_price(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    _commodity(client, "CHF")
    _commodity(client, "USD")
    body = {
        "price_date": "2026-01-01",
        "base_symbol": "USD",
        "quote": {"amount": "0.90", "symbol": "CHF"},
        "entity_metadata": {"source": "ecb"},
    }
    return _post(client, "/prices", body)["name"], "price", body


def _make_balance_assertion(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    _commodity(client, "CHF")
    body = {
        "assertion_date": "2026-01-01",
        "account": _account(client),
        "amount": {"amount": "100.00", "symbol": "CHF"},
        "entity_metadata": {"source": "bank"},
    }
    name = _post(client, "/balanceAssertions", body)["name"]
    return name, "balance_assertion", body


def _make_attachment(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    body = {
        "account": _account(client),
        "attachment_date": "2026-01-01",
        "original_filename": "statement.pdf",
        "media_type": "application/pdf",
        "entity_metadata": {"viseca": {}},
    }
    return _post(client, "/attachments", body)["name"], "attachment", body


def _make_transaction(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    _commodity(client, "CHF")
    checking = _account(client)
    food = _account(client, "Expenses:Food")
    body = {
        "transaction_date": "2026-01-01",
        "payee": "Migros",
        "tags": ["groceries"],
        "entity_metadata": {"viseca": {}},
        "import_metadata": {"source_native_ids": ["viseca:abc"]},
        "postings": [
            {"account": checking, "units": {"amount": "-10.00", "symbol": "CHF"}},
            {"account": food, "units": {"amount": "10.00", "symbol": "CHF"}},
        ],
    }
    return _post(client, "/transactions", body)["name"], "transaction", body


def _make_importer(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    return "importers/fake", "importer", {"config": {"key": "value"}}


FACTORIES: dict[str, Factory] = {
    "account": _make_account,
    "commodity": _make_commodity,
    "price": _make_price,
    "balance_assertion": _make_balance_assertion,
    "attachment": _make_attachment,
    "transaction": _make_transaction,
    "importer": _make_importer,
}


RESOURCES = [kind for kind in FACTORIES if kind != "importer"]


@pytest.mark.parametrize("kind", RESOURCES)
def test_patch_without_update_mask_writes_only_the_fields_sent(
    client: TestClient, kind: str
) -> None:
    # AIP-134: an omitted mask is the fields present in the body.
    name, _, body = FACTORIES[kind](client)
    before = client.get(_path(name)).json()
    sent = {k: v for k, v in body.items() if k != "entity_metadata"}

    response = client.patch(_path(name), json=sent)

    assert response.status_code == 200, response.text
    assert response.json()["entity_metadata"] == before["entity_metadata"] != {}


def test_patch_without_update_mask_on_an_importer(client: TestClient) -> None:
    response = client.patch("/importers/fake", json={"config": {"key": "new"}})

    assert response.status_code == 200, response.text
    assert response.json()["config"] == {"key": "new"}


def _without_bookkeeping(resource: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in resource.items() if k not in {"etag", "update_time"}}


@pytest.mark.parametrize("kind", RESOURCES)
@pytest.mark.parametrize("params", [{}, {"update_mask": "entity_metadata"}])
def test_a_patch_may_send_only_the_fields_it_changes(
    client: TestClient, kind: str, params: dict[str, str]
) -> None:
    # AIP-134: fields outside the mask need not be in the body.
    name, _, _ = FACTORIES[kind](client)
    before = client.get(_path(name)).json()

    response = client.patch(_path(name), json={"entity_metadata": {"k": "v"}}, params=params)

    assert response.status_code == 200, response.text
    after = response.json()
    assert after["entity_metadata"] == {"k": "v"}
    assert _without_bookkeeping({**after, "entity_metadata": None}) == _without_bookkeeping(
        {**before, "entity_metadata": None}
    )


def test_a_masked_required_field_missing_from_the_body_is_rejected(client: TestClient) -> None:
    name, _, _ = FACTORIES["account"](client)

    response = client.patch(_path(name), json={}, params={"update_mask": "account_name"})

    assert response.status_code == 400, response.text
    assert error_reason(response) == "INVALID_REQUEST"
    assert "account_name" in response.json()["error"]["message"]


def test_a_masked_optional_field_missing_from_the_body_is_cleared(client: TestClient) -> None:
    name, _, _ = FACTORIES["transaction"](client)

    response = client.patch(_path(name), json={}, params={"update_mask": "payee,tags"})

    assert response.status_code == 200, response.text
    assert response.json()["payee"] is None
    assert response.json()["tags"] == []


def test_an_update_mask_of_star_replaces_the_whole_resource(client: TestClient) -> None:
    name, _, _ = FACTORIES["account"](client)

    response = client.patch(
        _path(name),
        json={"account_name": "Assets:Renamed", "effective_start_date": "2021-01-01"},
        params={"update_mask": "*"},
    )

    assert response.status_code == 200, response.text
    assert response.json()["account_name"] == "Assets:Renamed"
    assert response.json()["entity_metadata"] == {}  # not sent, so cleared


def test_a_body_without_any_updatable_field_is_rejected(client: TestClient) -> None:
    name, _, _ = FACTORIES["account"](client)

    response = client.patch(_path(name), json={"name": name})

    assert response.status_code == 400, response.text
    assert error_reason(response) == "INVALID_UPDATE_MASK"
    assert "no updatable field" in response.json()["error"]["message"]


@pytest.mark.parametrize("kind", RESOURCES)
def test_a_resource_as_returned_by_get_is_a_valid_patch_body(client: TestClient, kind: str) -> None:
    name, _, _ = FACTORIES[kind](client)
    resource = client.get(_path(name)).json()

    response = client.patch(
        _path(name),
        json={**resource, "entity_metadata": {"edited": "yes"}},
        params={"update_mask": "entity_metadata"},
    )

    assert response.status_code == 200, response.text
    assert response.json()["entity_metadata"] == {"edited": "yes"}


@pytest.mark.parametrize("kind", FACTORIES)
@pytest.mark.parametrize("mask", ["", " , ", "not_a_field"])
def test_patch_with_invalid_update_mask_is_rejected(
    client: TestClient, kind: str, mask: str
) -> None:
    name, key, body = FACTORIES[kind](client)

    response = client.patch(_path(name), json=body, params={"update_mask": mask})

    assert response.status_code == 400, response.text
    assert error_reason(response) == "INVALID_UPDATE_MASK"


# (kind, update_mask, field changes sent in the body, fields that must keep their old value)
PARTIAL_UPDATES = [
    (
        "account",
        "account_name",
        {"account_name": "Assets:Bank:Renamed", "entity_metadata": {}},
        ["entity_metadata", "effective_start_date"],
    ),
    (
        "commodity",
        "ticker",
        {"symbol": "XYZ", "ticker": "XYZ.SW", "entity_metadata": {}},
        ["symbol", "entity_metadata"],
    ),
    (
        "price",
        "quote",
        {"price_date": "2026-02-02", "quote": {"amount": "0.9500000000", "symbol": "CHF"}},
        ["price_date", "entity_metadata"],
    ),
    (
        "balance_assertion",
        "amount",
        {
            "assertion_date": "2026-02-02",
            "amount": {"amount": "200.00", "symbol": "CHF"},
            "entity_metadata": {},
        },
        ["assertion_date", "entity_metadata"],
    ),
    (
        "attachment",
        "original_filename",
        {"original_filename": "renamed.pdf", "media_type": None, "entity_metadata": {}},
        ["media_type", "entity_metadata"],
    ),
    (
        "transaction",
        "payee",
        {"payee": "Coop", "tags": [], "entity_metadata": {}, "import_metadata": None},
        ["tags", "entity_metadata", "import_metadata"],
    ),
]


@pytest.mark.parametrize(
    ("kind", "mask", "changes", "preserved"),
    PARTIAL_UPDATES,
    ids=[case[0] for case in PARTIAL_UPDATES],
)
def test_patch_writes_only_masked_fields(
    client: TestClient,
    kind: str,
    mask: str,
    changes: dict[str, Any],
    preserved: list[str],
) -> None:
    name, key, body = FACTORIES[kind](client)
    before = client.get(_path(name)).json()

    response = client.patch(_path(name), json={**body, **changes}, params={"update_mask": mask})

    assert response.status_code == 200, response.text
    after = response.json()
    for field in mask.split(","):
        assert after[field] == changes[field]
    for field in preserved:
        assert after[field] == before[field], field


def test_patch_entity_metadata_is_written_when_masked(client: TestClient) -> None:
    # commodity and price used to ignore entity_metadata on update altogether
    for kind in ("commodity", "price"):
        name, key, body = FACTORIES[kind](client)

        response = client.patch(
            f"/{name}",
            json={**body, "entity_metadata": {"edited": True}},
            params={"update_mask": "entity_metadata"},
        )

        assert response.status_code == 200, response.text
        assert response.json()["entity_metadata"] == {"edited": True}
