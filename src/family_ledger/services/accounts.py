from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from family_ledger.api.schemas import (
    AccountCreate,
    AccountResource,
    AccountUpdate,
    ListAccountsResponse,
)
from family_ledger.models import Account
from family_ledger.services.errors import NotFoundError, commit_or_raise
from family_ledger.services.etags import check_etag
from family_ledger.services.identifiers import generate_resource_name
from family_ledger.services.pagination import run_list_page
from family_ledger.services.update_mask import apply_patch, parse_update_mask
from family_ledger.services.validation import resource_name, validate_account_effective_dates


def serialize_account(account: Account) -> AccountResource:
    return AccountResource.model_validate(account)


def list_accounts_page(
    session: Session, *, page_size: int | None, page_token: str | None
) -> ListAccountsResponse:
    accounts, next_page_token = run_list_page(
        session,
        select(Account).order_by(Account.account_name),
        page_size=page_size,
        page_token=page_token,
    )
    return ListAccountsResponse(
        accounts=[serialize_account(a) for a in accounts],
        next_page_token=next_page_token,
    )


def get_account_by_name(session: Session, account: str) -> AccountResource:
    resource = resource_name("accounts", account)
    account_row = session.scalar(select(Account).where(Account.name == resource))
    if account_row is None:
        raise NotFoundError(code="account_not_found", message="Account not found")
    return serialize_account(account_row)


ACCOUNT_UPDATE_FIELDS = (
    "account_name",
    "effective_start_date",
    "effective_end_date",
    "entity_metadata",
)


def update_account(
    session: Session, account: str, patch: AccountUpdate, update_mask: str | None
) -> AccountResource:
    mask = parse_update_mask(update_mask, ACCOUNT_UPDATE_FIELDS, patch.model_fields_set)
    resource = resource_name("accounts", account)
    account_row = session.scalar(select(Account).where(Account.name == resource))
    if account_row is None:
        raise NotFoundError(code="account_not_found", message="Account not found")
    check_etag(session, account_row, patch.etag)
    payload = apply_patch(serialize_account(account_row), patch, mask, AccountCreate)
    start = (
        payload.effective_start_date
        if "effective_start_date" in mask
        else account_row.effective_start_date
    )
    end = (
        payload.effective_end_date
        if "effective_end_date" in mask
        else account_row.effective_end_date
    )
    validate_account_effective_dates(start, end)
    if "account_name" in mask:
        account_row.account_name = payload.account_name
    account_row.effective_start_date = start
    account_row.effective_end_date = end
    if "entity_metadata" in mask:
        account_row.entity_metadata = payload.entity_metadata
    commit_or_raise(session)
    session.refresh(account_row)
    return serialize_account(account_row)


def create_account(session: Session, payload: AccountCreate) -> AccountResource:
    validate_account_effective_dates(payload.effective_start_date, payload.effective_end_date)
    account = Account(
        name=generate_resource_name("accounts", "acc"),
        account_name=payload.account_name,
        effective_start_date=payload.effective_start_date,
        effective_end_date=payload.effective_end_date,
        entity_metadata=payload.entity_metadata,
    )
    session.add(account)
    commit_or_raise(session)
    session.refresh(account)
    return serialize_account(account)
