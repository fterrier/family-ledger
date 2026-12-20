"""Every mutable ledger resource carries an etag (AIP-154) and update_time (AIP-148).

PATCH and DELETE accept the etag (on the resource, and as `?etag=` on DELETE per
AIP-135): a stale one is rejected with 409 and nothing changes; without one the
write is unconditional.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

import pytest
from api_helpers import make_client
from fastapi.testclient import TestClient
from test_api_update_mask import FACTORIES, _path

STALE = '"1"'
VERSIONED = ["account", "commodity", "price", "balance_assertion", "attachment", "transaction"]
DELETABLE = ["commodity", "price", "balance_assertion", "attachment", "transaction"]


@pytest.fixture
def client() -> TestClient:
    return make_client()


def _get(client: TestClient, name: str) -> dict[str, Any]:
    response = client.get(_path(name))
    assert response.status_code == 200, response.text
    return response.json()


def _patch_metadata(
    client: TestClient, kind: str, etag: str | None
) -> tuple[str, dict[str, Any], Any]:
    """Creates a resource and PATCHes its entity_metadata with the given etag
    ("current" for the resource's own, None for none). Returns the name, the
    resource before the PATCH and the response."""
    name, key, body = FACTORIES[kind](client)
    before = _get(client, name)
    sent = {**body, "entity_metadata": {"edited": "yes"}}
    if etag is not None:
        sent["etag"] = before["etag"] if etag == "current" else etag
    response = client.patch(_path(name), json={key: sent, "update_mask": "entity_metadata"})
    return name, before, response


@pytest.mark.parametrize("kind", VERSIONED)
def test_resources_carry_an_etag_and_update_time(client: TestClient, kind: str) -> None:
    name, _, _ = FACTORIES[kind](client)

    resource = _get(client, name)

    assert resource["etag"].startswith('"') and resource["etag"].endswith('"')
    datetime.fromisoformat(resource["update_time"])


@pytest.mark.parametrize("kind", VERSIONED)
def test_patch_with_the_current_etag_succeeds_and_changes_it(client: TestClient, kind: str) -> None:
    _, before, response = _patch_metadata(client, kind, "current")

    assert response.status_code == 200, response.text
    after = response.json()
    assert after["entity_metadata"] == {"edited": "yes"}
    assert after["etag"] != before["etag"]
    assert after["update_time"] >= before["update_time"]


@pytest.mark.parametrize("kind", VERSIONED)
def test_patch_with_a_stale_etag_is_rejected_and_changes_nothing(
    client: TestClient, kind: str
) -> None:
    name, _, response = _patch_metadata(client, kind, STALE)

    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == "etag_mismatch"
    assert _get(client, name)["entity_metadata"] != {"edited": "yes"}


@pytest.mark.parametrize("kind", VERSIONED)
def test_patch_without_an_etag_is_unconditional(client: TestClient, kind: str) -> None:
    _, _, response = _patch_metadata(client, kind, None)

    assert response.status_code == 200, response.text


@pytest.mark.parametrize("kind", DELETABLE)
def test_delete_with_a_stale_etag_is_rejected(client: TestClient, kind: str) -> None:
    name, _, _ = FACTORIES[kind](client)

    response = client.delete(_path(name), params={"etag": STALE})

    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == "etag_mismatch"
    _get(client, name)


@pytest.mark.parametrize("kind", DELETABLE)
def test_delete_with_the_current_etag_succeeds(client: TestClient, kind: str) -> None:
    name, _, _ = FACTORIES[kind](client)

    response = client.delete(_path(name), params={"etag": _get(client, name)["etag"]})

    assert response.status_code == 204, response.text
    assert client.get(_path(name)).status_code == 404


@pytest.mark.parametrize("kind", DELETABLE)
def test_an_empty_etag_counts_as_none(client: TestClient, kind: str) -> None:
    name, _, _ = FACTORIES[kind](client)

    response = client.delete(_path(name), params={"etag": ""})

    assert response.status_code == 204, response.text


@pytest.mark.parametrize(
    "kind", ["account", "commodity", "price", "balance_assertion", "attachment"]
)
def test_create_does_not_take_an_etag(client: TestClient, kind: str) -> None:
    openapi = client.get("/openapi.json").json()["components"]["schemas"]
    create = {k: v for k, v in openapi.items() if k.startswith("Create") and k.endswith("Request")}
    for schema in create.values():
        for ref in schema["properties"].values():
            body = openapi[ref["$ref"].rsplit("/", 1)[1]]
            assert "etag" not in body["properties"], ref
