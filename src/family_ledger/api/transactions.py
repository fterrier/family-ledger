from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from family_ledger.api._helpers import DbSession, UpdateMask
from family_ledger.api.auth import require_api_token
from family_ledger.api.schemas import (
    DoctorLedgerRequest,
    DoctorLedgerResponse,
    ListTransactionsResponse,
    MergeTransactionRequest,
    SplitTransactionRequest,
    TransactionNormalizeData,
    TransactionResource,
    TransactionUpdateData,
    UnsplitTransactionRequest,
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
    return transactions_service.list_transactions_page(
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
        return doctor_service.doctor_ledger(session, request)


@router.post(
    "/transactions",
    response_model=TransactionResource,
    status_code=status.HTTP_201_CREATED,
)
def create_transaction(
    body: TransactionNormalizeData,
    session: DbSession,
    response: Response,
    validate_only: Annotated[
        bool, Query(description="Return the transaction without creating it.")
    ] = False,
) -> TransactionResource:
    if validate_only:
        response.status_code = status.HTTP_200_OK  # nothing was created
    return transactions_service.create_transaction(session, body, validate_only)


@router.patch("/transactions/{transaction:path}", response_model=TransactionResource)
def update_transaction(
    transaction: str,
    body: TransactionUpdateData,
    session: DbSession,
    update_mask: UpdateMask = None,
    validate_only: Annotated[
        bool, Query(description="Return the updated transaction without storing it.")
    ] = False,
) -> TransactionResource:
    return transactions_service.update_transaction(
        session, transaction, body, update_mask, validate_only
    )


@router.get("/transactions/{transaction:path}", response_model=TransactionResource)
def get_transaction(
    transaction: str, session: DbSession, convert: str | None = None
) -> TransactionResource:
    return transactions_service.get_transaction_by_name(session, transaction, convert=convert)


@router.delete("/transactions/{transaction:path}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(transaction: str, session: DbSession, etag: str | None = None) -> None:
    transactions_service.delete_transaction(session, transaction, etag)


@router.post("/transactions:merge", response_model=TransactionResource)
def merge_transactions(body: MergeTransactionRequest, session: DbSession) -> TransactionResource:
    return transactions_service.merge_transactions(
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
    return transactions_service.split_transaction(session, transaction, request)


@router.post("/transactions/{transaction:path}:unsplit", response_model=TransactionResource)
def unsplit_transaction(
    transaction: str, request: UnsplitTransactionRequest, session: DbSession
) -> TransactionResource:
    return transactions_service.unsplit_transaction(session, transaction, request)
