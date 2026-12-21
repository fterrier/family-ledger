from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from family_ledger.api.schemas import (
    BalanceAssertionCreate,
    BalanceAssertionResource,
    BalanceAssertionUpdate,
    ListBalanceAssertionsResponse,
    MoneyValue,
)
from family_ledger.models import BalanceAssertion
from family_ledger.services.errors import NotFoundError, commit_or_raise
from family_ledger.services.etags import check_etag
from family_ledger.services.identifiers import generate_resource_name
from family_ledger.services.pagination import run_list_page
from family_ledger.services.update_mask import apply_patch, parse_update_mask
from family_ledger.services.validation import resolve_account, resource_name, validate_symbols_exist


def serialize_balance_assertion(assertion: BalanceAssertion) -> BalanceAssertionResource:
    return BalanceAssertionResource(
        name=assertion.name,
        assertion_date=assertion.assertion_date,
        account=assertion.account.name,
        amount=MoneyValue(amount=assertion.amount, symbol=assertion.symbol),
        entity_metadata=assertion.entity_metadata,
        etag=assertion.etag,
        update_time=assertion.update_time,
    )


def list_balance_assertions_page(
    session: Session, *, page_size: int | None, page_token: str | None
) -> ListBalanceAssertionsResponse:
    assertions, next_page_token = run_list_page(
        session,
        select(BalanceAssertion)
        .options(selectinload(BalanceAssertion.account))
        .order_by(BalanceAssertion.assertion_date, BalanceAssertion.name),
        page_size=page_size,
        page_token=page_token,
    )
    return ListBalanceAssertionsResponse(
        balance_assertions=[serialize_balance_assertion(a) for a in assertions],
        next_page_token=next_page_token,
    )


def create_balance_assertion(
    session: Session, payload: BalanceAssertionCreate
) -> BalanceAssertionResource:
    account = resolve_account(session, payload.account)
    validate_symbols_exist(session, {payload.amount.symbol})
    assertion = BalanceAssertion(
        name=generate_resource_name("balanceAssertions", "bal"),
        assertion_date=payload.assertion_date,
        account=account,
        amount=payload.amount.amount,
        symbol=payload.amount.symbol,
        entity_metadata=payload.entity_metadata,
    )
    session.add(assertion)
    commit_or_raise(session)
    persisted = session.scalar(
        select(BalanceAssertion)
        .options(selectinload(BalanceAssertion.account))
        .where(BalanceAssertion.id == assertion.id)
    )
    assert persisted is not None
    return serialize_balance_assertion(persisted)


BALANCE_ASSERTION_UPDATE_FIELDS = ("assertion_date", "account", "amount", "entity_metadata")


def update_balance_assertion(
    session: Session,
    balance_assertion: str,
    patch: BalanceAssertionUpdate,
    update_mask: str | None,
) -> BalanceAssertionResource:
    mask = parse_update_mask(update_mask, BALANCE_ASSERTION_UPDATE_FIELDS, patch.model_fields_set)
    resource = resource_name("balanceAssertions", balance_assertion)
    assertion = session.scalar(
        select(BalanceAssertion)
        .options(selectinload(BalanceAssertion.account))
        .where(BalanceAssertion.name == resource)
    )
    if assertion is None:
        raise NotFoundError(
            code="balance_assertion_not_found", message="Balance assertion not found"
        )
    check_etag(session, assertion, patch.etag)
    payload = apply_patch(
        serialize_balance_assertion(assertion), patch, mask, BalanceAssertionCreate
    )
    if "assertion_date" in mask:
        assertion.assertion_date = payload.assertion_date
    if "account" in mask:
        assertion.account = resolve_account(session, payload.account)
    if "amount" in mask:
        validate_symbols_exist(session, {payload.amount.symbol})
        assertion.amount = payload.amount.amount
        assertion.symbol = payload.amount.symbol
    if "entity_metadata" in mask:
        assertion.entity_metadata = payload.entity_metadata
    commit_or_raise(session)
    persisted = session.scalar(
        select(BalanceAssertion)
        .options(selectinload(BalanceAssertion.account))
        .where(BalanceAssertion.id == assertion.id)
    )
    assert persisted is not None
    return serialize_balance_assertion(persisted)


def delete_balance_assertion(
    session: Session, balance_assertion: str, etag: str | None = None
) -> None:
    resource = resource_name("balanceAssertions", balance_assertion)
    assertion = session.scalar(select(BalanceAssertion).where(BalanceAssertion.name == resource))
    if assertion is None:
        raise NotFoundError(
            code="balance_assertion_not_found", message="Balance assertion not found"
        )
    check_etag(session, assertion, etag)
    session.delete(assertion)
    commit_or_raise(session)


def get_balance_assertion_by_name(
    session: Session, balance_assertion: str
) -> BalanceAssertionResource:
    resource = resource_name("balanceAssertions", balance_assertion)
    assertion = session.scalar(
        select(BalanceAssertion)
        .options(selectinload(BalanceAssertion.account))
        .where(BalanceAssertion.name == resource)
    )
    if assertion is None:
        raise NotFoundError(
            code="balance_assertion_not_found", message="Balance assertion not found"
        )
    return serialize_balance_assertion(assertion)
