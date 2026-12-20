from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from family_ledger.api._helpers import DbSession, _call_service
from family_ledger.api.auth import require_api_token
from family_ledger.api.schemas import (
    CreateTransactionRequest,
    DoctorLedgerRequest,
    DoctorLedgerResponse,
    ListTransactionsResponse,
    MergeTransactionRequest,
    NormalizeTransactionRequest,
    NormalizeTransactionResponse,
    SplitTransactionRequest,
    TransactionResource,
    UnsplitTransactionRequest,
    UpdateTransactionRequest,
)
from family_ledger.db import read_only_transaction
from family_ledger.services import doctor as doctor_service
from family_ledger.services import transactions as transactions_service
from family_ledger.services.transactions import TRANSACTION_FILTER_HELP

router = APIRouter(dependencies=[Depends(require_api_token)])


@router.get("/transactions", response_model=ListTransactionsResponse)
def list_transactions(
    session: DbSession,
    page_size: int | None = None,
    page_token: str | None = None,
    filter: Annotated[
        str | None,
        Query(description=f"AIP-160 filter (subset). {TRANSACTION_FILTER_HELP}"),
    ] = None,
    order_by: Annotated[
        str | None, Query(description="AIP-132 ordering: `transaction_date [desc]`.")
    ] = None,
    convert: str | None = None,
) -> ListTransactionsResponse:
    return _call_service(
        transactions_service.list_transactions_page,
        session,
        page_size=page_size,
        page_token=page_token,
        filter=filter,
        order_by=order_by,
        convert=convert,
    )


@router.post("/ledger:doctor", response_model=DoctorLedgerResponse)
def doctor_ledger(request: DoctorLedgerRequest, session: DbSession) -> DoctorLedgerResponse:
    with read_only_transaction(session):
        return _call_service(doctor_service.doctor_ledger, session, request)


@router.post(
    "/transactions:normalize",
    response_model=NormalizeTransactionResponse,
    response_model_exclude_none=True,
)
def normalize_transaction(
    request: NormalizeTransactionRequest,
    session: DbSession,
) -> NormalizeTransactionResponse:
    return _call_service(transactions_service.normalize_transaction, session, request.transaction)


@router.post(
    "/transactions",
    response_model=TransactionResource,
    status_code=status.HTTP_201_CREATED,
)
def create_transaction(
    request: CreateTransactionRequest, session: DbSession
) -> TransactionResource:
    return _call_service(transactions_service.create_transaction, session, request.transaction)


@router.patch("/transactions/{transaction:path}", response_model=TransactionResource)
def update_transaction(
    transaction: str,
    request: UpdateTransactionRequest,
    session: DbSession,
) -> TransactionResource:
    return _call_service(
        transactions_service.update_transaction,
        session,
        transaction,
        request.transaction,
        request.update_mask,
        request.transaction.etag,
    )


@router.get("/transactions/{transaction:path}", response_model=TransactionResource)
def get_transaction(
    transaction: str, session: DbSession, convert: str | None = None
) -> TransactionResource:
    return _call_service(
        transactions_service.get_transaction_by_name, session, transaction, convert=convert
    )


@router.delete("/transactions/{transaction:path}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(transaction: str, session: DbSession, etag: str | None = None) -> None:
    _call_service(transactions_service.delete_transaction, session, transaction, etag)


@router.post("/transactions:merge", response_model=TransactionResource)
def merge_transactions(body: MergeTransactionRequest, session: DbSession) -> TransactionResource:
    return _call_service(
        transactions_service.merge_transactions,
        session,
        body.primary_transaction,
        body.secondary_transaction,
        primary_etag=body.primary_etag,
        secondary_etag=body.secondary_etag,
    )


@router.post("/transactions/{transaction:path}:split", response_model=TransactionResource)
def split_transaction(
    transaction: str, request: SplitTransactionRequest, session: DbSession
) -> TransactionResource:
    return _call_service(transactions_service.split_transaction, session, transaction, request)


@router.post("/transactions/{transaction:path}:unsplit", response_model=TransactionResource)
def unsplit_transaction(
    transaction: str, request: UnsplitTransactionRequest, session: DbSession
) -> TransactionResource:
    return _call_service(transactions_service.unsplit_transaction, session, transaction, request)
