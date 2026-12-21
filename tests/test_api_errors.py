"""Every error response has the AIP-193 shape:

{"error": {"code": <HTTP status>, "status": <canonical code>, "message": ...,
           "details": [{"@type": ".../google.rpc.ErrorInfo", "reason": ..., "domain": ...}]}}
"""

from __future__ import annotations

from typing import Any

import pytest
from api_helpers import create_account, make_client, make_unauthenticated_client
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import Response

ERROR_INFO = "type.googleapis.com/google.rpc.ErrorInfo"


@pytest.fixture
def client() -> TestClient:
    return make_client()


def _error(response: Response, code: int, status: str, reason: str) -> dict[str, Any]:
    assert response.status_code == code, response.text
    body = response.json()
    assert set(body) == {"error"}
    error = body["error"]
    assert error["code"] == code
    assert error["status"] == status
    assert isinstance(error["message"], str) and error["message"]
    assert error["details"] == [
        {"@type": ERROR_INFO, "reason": reason, "domain": "family-ledger", "metadata": {}}
    ]
    return error


def test_a_service_validation_error(client: TestClient) -> None:
    response = client.get("/transactions", params={"filter": "payee OR x"})

    _error(response, 400, "INVALID_ARGUMENT", "INVALID_FILTER")


def test_a_malformed_request_is_invalid_argument_not_422(client: TestClient) -> None:
    response = client.post("/accounts", json={"account_name": "Assets:Bank"})

    error = _error(response, 400, "INVALID_ARGUMENT", "INVALID_REQUEST")
    assert "effective_start_date" in error["message"]


def test_a_missing_resource(client: TestClient) -> None:
    response = client.get("/transactions/txn_nope")

    _error(response, 404, "NOT_FOUND", "TRANSACTION_NOT_FOUND")


def test_an_unknown_route(client: TestClient) -> None:
    _error(client.get("/nothing-here"), 404, "NOT_FOUND", "NOT_FOUND")


def test_a_stale_etag_is_aborted(client: TestClient) -> None:
    account = create_account(client, "Assets:Bank")

    response = client.patch(
        f"/{account['name']}",
        json={
            "account_name": "Assets:Renamed",
            "effective_start_date": "2020-01-01",
            "etag": '"1"',
        },
        params={"update_mask": "account_name"},
    )

    _error(response, 409, "ABORTED", "ETAG_MISMATCH")


def test_a_duplicate_already_exists(client: TestClient) -> None:
    create_account(client, "Assets:Bank")

    response = client.post(
        "/accounts",
        json={"account_name": "Assets:Bank", "effective_start_date": "2020-01-01"},
    )

    _error(response, 409, "ALREADY_EXISTS", "ALREADY_EXISTS")


def test_an_unexpected_failure_is_internal() -> None:
    client = make_client()
    app = client.app
    assert isinstance(app, FastAPI)

    def boom() -> None:
        raise RuntimeError("database exploded")

    app.add_api_route("/boom", boom)
    response = TestClient(app, raise_server_exceptions=False).get("/boom")

    error = _error(response, 500, "INTERNAL", "INTERNAL")
    assert "exploded" not in error["message"]  # internals are logged, not sent


def test_a_method_the_route_does_not_have_is_unimplemented(client: TestClient) -> None:
    _error(client.put("/accounts"), 405, "UNIMPLEMENTED", "UNIMPLEMENTED")


def test_the_openapi_schema_documents_aip193_errors_not_422(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    responses = [
        responses
        for path in schema["paths"].values()
        for operation in path.values()
        for responses in [operation["responses"]]
    ]

    assert all("422" not in r for r in responses)
    assert all(
        r["default"]["content"]["application/json"]["schema"]
        == {"$ref": "#/components/schemas/ErrorResponse"}
        for r in responses
    )
    assert "HTTPValidationError" not in schema["components"]["schemas"]


def test_a_missing_token_is_unauthenticated() -> None:
    response = make_unauthenticated_client().get("/accounts")

    _error(response, 401, "UNAUTHENTICATED", "UNAUTHENTICATED")
