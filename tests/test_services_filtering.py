from __future__ import annotations

import pytest

from family_ledger.services.errors import ValidationError
from family_ledger.services.filtering import (
    Call,
    Composite,
    Restriction,
    parse_filter,
    parse_order_by,
)


def test_empty_filter_has_no_terms() -> None:
    assert parse_filter(None) == []
    assert parse_filter("   ") == []


def test_comparison_with_quoted_and_bare_values() -> None:
    assert parse_filter('transaction_date >= "2026-01-01" AND transaction_date<2027-01-01') == [
        Restriction("transaction_date", ">=", "2026-01-01"),
        Restriction("transaction_date", "<", "2027-01-01"),
    ]


def test_has_on_repeated_field_with_traversal() -> None:
    assert parse_filter('postings.account_name:"Expenses:Food"') == [
        Restriction("postings.account_name", ":", "Expenses:Food"),
    ]


def test_composite_has_scopes_restrictions_to_one_element() -> None:
    assert parse_filter('postings:(account_name:"Assets:Broker" AND units.symbol = "USD")') == [
        Composite(
            "postings",
            [
                Restriction("account_name", ":", "Assets:Broker"),
                Restriction("units.symbol", "=", "USD"),
            ],
        )
    ]


def test_functions_without_arguments() -> None:
    assert parse_filter("has_unassigned_postings() AND in_last_import()") == [
        Call("has_unassigned_postings"),
        Call("in_last_import"),
    ]


def test_escaped_quotes_in_strings() -> None:
    assert parse_filter(r'payee = "Say \"hi\""') == [Restriction("payee", "=", 'Say "hi"')]


@pytest.mark.parametrize(
    "text",
    [
        "transaction_date",  # no operator
        'transaction_date >= "2026-01-01" OR payee = "x"',  # OR unsupported
        'NOT payee = "x"',  # negation unsupported
        'payee = "x" payee = "y"',  # implicit AND unsupported
        'payee = "unterminated',
        "has_unassigned_postings(",
        'postings:(account_name:"x"',
        "transaction_date >= ",
        "AND",
    ],
)
def test_rejects_unsupported_or_malformed_filters(text: str) -> None:
    with pytest.raises(ValidationError) as exc_info:
        parse_filter(text)
    assert exc_info.value.code == "invalid_filter"


def test_order_by() -> None:
    assert parse_order_by(None, allowed={"transaction_date"}) == []
    assert parse_order_by("transaction_date desc", allowed={"transaction_date"}) == [
        ("transaction_date", True)
    ]
    assert parse_order_by(" transaction_date ", allowed={"transaction_date"}) == [
        ("transaction_date", False)
    ]


@pytest.mark.parametrize("text", ["payee", "transaction_date down", "transaction_date asc"])
def test_order_by_rejects_unknown_fields_and_directions(text: str) -> None:
    with pytest.raises(ValidationError) as exc_info:
        parse_order_by(text, allowed={"transaction_date"})
    assert exc_info.value.code == "invalid_order_by"
