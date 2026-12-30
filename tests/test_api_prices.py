from __future__ import annotations

from decimal import Decimal

from api_helpers import create_commodity, error_reason, make_client


def test_create_and_get_price() -> None:
    client = make_client()

    create_commodity(client, "CHF")
    create_commodity(client, "USD")

    create_response = client.post(
        "/prices",
        json={
            "price_date": "2026-04-19",
            "base_symbol": "USD",
            "quote": {"amount": "0.92", "symbol": "CHF"},
        },
    )

    assert create_response.status_code == 201
    body = create_response.json()
    assert body["name"].startswith("prices/prc_")
    assert body["quote"]["symbol"] == "CHF"

    get_response = client.get(f"/prices/{body['name']}")

    assert get_response.status_code == 200
    assert get_response.json()["base_symbol"] == "USD"


def test_delete_price_removes_it_and_returns_204() -> None:
    client = make_client()
    create_commodity(client, "CHF")
    create_commodity(client, "USD")

    body = client.post(
        "/prices",
        json={
            "price_date": "2026-04-19",
            "base_symbol": "USD",
            "quote": {"amount": "0.92", "symbol": "CHF"},
        },
    ).json()
    name = body["name"]

    delete_resp = client.delete(f"/{name}")
    assert delete_resp.status_code == 204

    get_resp = client.get(f"/{name}")
    assert get_resp.status_code == 404


def test_delete_missing_price_returns_404() -> None:
    client = make_client()

    response = client.delete("/prices/prc_nonexistent")
    assert response.status_code == 404


def test_update_price() -> None:
    client = make_client()
    create_commodity(client, "CHF")
    create_commodity(client, "USD")

    body = client.post(
        "/prices",
        json={
            "price_date": "2026-04-19",
            "base_symbol": "USD",
            "quote": {"amount": "0.92", "symbol": "CHF"},
        },
    ).json()
    name = body["name"]

    patch_response = client.patch(
        f"/{name}",
        json={
            "price_date": "2026-04-20",
            "base_symbol": "USD",
            "quote": {"amount": "0.95", "symbol": "CHF"},
        },
        params={"update_mask": "price_date,base_symbol,quote"},
    )
    assert patch_response.status_code == 200
    updated = patch_response.json()
    assert updated["price_date"] == "2026-04-20"
    assert Decimal(updated["quote"]["amount"]) == Decimal("0.95")
    assert updated["name"] == name


def test_update_price_rejects_unknown_symbol() -> None:
    client = make_client()
    create_commodity(client, "CHF")
    create_commodity(client, "USD")

    body = client.post(
        "/prices",
        json={
            "price_date": "2026-04-19",
            "base_symbol": "USD",
            "quote": {"amount": "0.92", "symbol": "CHF"},
        },
    ).json()

    patch_response = client.patch(
        f"/{body['name']}",
        json={
            "price_date": "2026-04-19",
            "base_symbol": "UNKNOWN",
            "quote": {"amount": "0.92", "symbol": "CHF"},
        },
        params={"update_mask": "price_date,base_symbol,quote"},
    )
    assert patch_response.status_code == 400


def test_create_price_rejects_unknown_symbol() -> None:
    client = make_client()

    response = client.post(
        "/prices",
        json={
            "price_date": "2026-04-19",
            "base_symbol": "USD",
            "quote": {"amount": "0.92", "symbol": "CHF"},
        },
    )

    assert response.status_code == 400
    assert error_reason(response) == "COMMODITY_NOT_FOUND"


def _add_price(client, day: str, base: str, amount: str, quote: str = "CHF") -> None:
    response = client.post(
        "/prices",
        json={"price_date": day, "base_symbol": base, "quote": {"amount": amount, "symbol": quote}},
    )
    assert response.status_code == 201


def test_list_prices_filters_by_commodity_and_date_newest_first() -> None:
    client = make_client()
    for symbol in ("CHF", "USD", "VTI"):
        create_commodity(client, symbol)
    _add_price(client, "2025-12-31", "VTI", "250")
    _add_price(client, "2026-01-02", "VTI", "251")
    _add_price(client, "2026-03-01", "VTI", "260")
    _add_price(client, "2026-02-01", "USD", "0.9")

    response = client.get(
        "/prices",
        params={
            "filter": "base_symbol = VTI AND price_date >= 2026-01-01",
            "order_by": "price_date desc",
        },
    )

    assert response.status_code == 200
    prices = response.json()["prices"]
    assert [(p["price_date"], p["base_symbol"]) for p in prices] == [
        ("2026-03-01", "VTI"),
        ("2026-01-02", "VTI"),
    ]


def test_list_prices_oldest_first_by_default() -> None:
    client = make_client()
    for symbol in ("CHF", "USD"):
        create_commodity(client, symbol)
    _add_price(client, "2026-02-01", "USD", "0.9")
    _add_price(client, "2026-01-01", "USD", "0.8")

    prices = client.get("/prices").json()["prices"]

    assert [p["price_date"] for p in prices] == ["2026-01-01", "2026-02-01"]


def test_list_prices_rejects_what_it_cannot_filter_or_order_by() -> None:
    client = make_client()

    unknown_field = client.get("/prices", params={"filter": "quote.amount > 1"})
    bad_date = client.get("/prices", params={"filter": "price_date >= soon"})
    bad_order = client.get("/prices", params={"order_by": "base_symbol"})

    assert unknown_field.status_code == 400
    assert error_reason(unknown_field) == "INVALID_FILTER"
    assert bad_date.status_code == 400
    assert error_reason(bad_date) == "INVALID_FILTER"
    assert bad_order.status_code == 400
    assert error_reason(bad_order) == "INVALID_ORDER_BY"
