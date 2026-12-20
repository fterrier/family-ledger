"""Which changes bump a Versioned row's version (its etag)."""

from __future__ import annotations

from collections.abc import Generator
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from family_ledger.models import Account, BalanceAssertion, Base, Posting, Transaction


@pytest.fixture
def session() -> Generator[Session, None, None]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as s:
        yield s


def _account(session: Session, name: str) -> Account:
    account = Account(
        name=f"accounts/{name}", account_name=name, effective_start_date=date(2020, 1, 1)
    )
    session.add(account)
    return account


def _transaction(session: Session, account: Account) -> Transaction:
    transaction = Transaction(name="transactions/t", transaction_date=date(2026, 1, 1))
    transaction.postings.append(
        Posting(account=account, posting_order=1, units_amount=Decimal("1"), units_symbol="CHF")
    )
    session.add(transaction)
    session.commit()
    return transaction


def test_changing_a_column_bumps_the_version(session: Session) -> None:
    account = _account(session, "Assets:Bank")
    session.commit()
    before = account.etag

    account.account_name = "Assets:Bank:Renamed"
    session.commit()

    assert account.etag != before


def test_a_no_op_write_keeps_the_version(session: Session) -> None:
    account = _account(session, "Assets:Bank")
    session.commit()
    before = account.etag

    account.account_name = "Assets:Bank"
    session.commit()

    assert account.etag == before


def test_editing_a_posting_in_place_bumps_its_transaction(session: Session) -> None:
    transaction = _transaction(session, _account(session, "Assets:Bank"))
    before = transaction.etag

    transaction.postings[0].units_amount = Decimal("2")
    session.commit()

    assert transaction.etag != before


def test_replacing_postings_bumps_the_transaction(session: Session) -> None:
    bank = _account(session, "Assets:Bank")
    transaction = _transaction(session, bank)
    before = transaction.etag

    transaction.postings.clear()
    session.flush()
    transaction.postings.append(
        Posting(account=bank, posting_order=1, units_amount=Decimal("3"), units_symbol="CHF")
    )
    session.commit()

    assert transaction.etag != before


def test_moving_a_child_does_not_bump_the_account_it_left(session: Session) -> None:
    bank, savings = _account(session, "Assets:Bank"), _account(session, "Assets:Savings")
    assertion = BalanceAssertion(
        name="balanceAssertions/b",
        assertion_date=date(2026, 1, 1),
        account=bank,
        amount=Decimal("1"),
        symbol="CHF",
    )
    session.add(assertion)
    session.commit()
    assert bank.balance_assertions == [assertion]  # the collection is loaded
    bank_before, savings_before = bank.etag, savings.etag

    assertion.account = savings
    session.commit()

    assert (bank.etag, savings.etag) == (bank_before, savings_before)
