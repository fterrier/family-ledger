from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from family_ledger.importers.result import EntityCounts as EntityCounts  # noqa: F401
from family_ledger.importers.result import EntityErrors as EntityErrors  # noqa: F401
from family_ledger.importers.result import ImportResult as ImportResult  # noqa: F401

_TAG_RE = re.compile(r"^\S+$")


class MoneyValue(BaseModel):
    amount: Decimal
    symbol: str


class NormalizeMoneyValue(BaseModel):
    amount: Decimal
    symbol: str | None = None


class NormalizePriceValue(BaseModel):
    amount: Decimal | None = None
    symbol: str


class PostingPayload(BaseModel):
    # None represents an unassigned posting — no account chosen yet (e.g.
    # the remainder of a :split). Excluded from balance computation.
    # account_name is always None alongside it (no placeholder text is ever
    # substituted in storage or responses).
    account: str | None = None
    account_name: str | None = None  # Beancount path in responses; ignored on input
    units: MoneyValue
    narration: str | None = None
    cost: MoneyValue | None = None
    price: MoneyValue | None = None
    # Cost/price-adjusted value, or raw units when there's neither.
    # Computed by the server on every read; not settable — ignored on
    # create/update input, and absent from normalize's echoed `transaction`.
    weight: MoneyValue | None = None
    # The posting's weight (its cost/price-adjusted value, or raw units when
    # there's no cost/price — see `weight` above) valued in the requested
    # `convert` currency at the transaction date (GET
    # /transactions?convert=SYM). The weight is always the conversion
    # basis, never a shortcut through raw `units` just because they happen
    # to already be the target currency — e.g. 100 CHF bought at cost {1.2
    # USD} was really 120 USD spent, and converts as that 120 USD re-priced
    # at the transaction date's rate, not as a trivial 100 CHF. Null
    # without the param, or when no price path exists for the weight's
    # currency. Response-only; ignored on input.
    converted_weights: MoneyValue | None = None
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class ImportMetadata(BaseModel):
    source_native_ids: list[str] = Field(default_factory=list)
    import_timestamp: datetime | None = None


class VersionedResource(BaseModel):
    # Output-only, changed by every write: the etag (AIP-154) and update_time
    # (AIP-148). Clients send the etag back to make a write conditional: on
    # PATCH in the body, on DELETE as ?etag=.
    etag: str
    update_time: datetime


class Conditional(BaseModel):
    # PATCH only: when set, the update is rejected with 409 unless it is the
    # resource's current etag; when omitted, the update is unconditional.
    etag: str | None = None


class AccountData(BaseModel):
    account_name: str
    effective_start_date: date
    effective_end_date: date | None = None
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class AccountResource(AccountData, VersionedResource):
    model_config = ConfigDict(from_attributes=True)

    name: str


class AccountCreate(AccountData):
    pass


class AccountUpdate(AccountCreate, Conditional):
    pass


class CommodityData(BaseModel):
    symbol: str
    ticker: str | None = None
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class CommodityResource(CommodityData, VersionedResource):
    model_config = ConfigDict(from_attributes=True)

    name: str


class CommodityCreate(CommodityData):
    pass


class CommodityUpdate(CommodityCreate, Conditional):
    pass


class PriceData(BaseModel):
    price_date: date
    base_symbol: str
    quote: MoneyValue
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class PriceResource(PriceData, VersionedResource):
    model_config = ConfigDict(from_attributes=True)

    name: str


class PriceCreate(PriceData):
    pass


class PriceUpdate(PriceCreate, Conditional):
    pass


class UpdatePriceRequest(BaseModel):
    price: PriceUpdate
    update_mask: str


class ListPricesResponse(BaseModel):
    prices: list[PriceResource]
    next_page_token: str | None = None


class BalanceAssertionData(BaseModel):
    assertion_date: date
    account: str
    amount: MoneyValue
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class BalanceAssertionResource(BalanceAssertionData, VersionedResource):
    model_config = ConfigDict(from_attributes=True)

    name: str


class BalanceAssertionCreate(BalanceAssertionData):
    pass


class BalanceAssertionUpdate(BalanceAssertionCreate, Conditional):
    pass


class ListBalanceAssertionsResponse(BaseModel):
    balance_assertions: list[BalanceAssertionResource]
    next_page_token: str | None = None


class AttachmentData(BaseModel):
    account: str
    attachment_date: date
    original_filename: str
    media_type: str | None = None
    status: str
    document_url: str | None = None
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class AttachmentResource(AttachmentData, VersionedResource):
    model_config = ConfigDict(from_attributes=True)

    name: str
    storage_metadata: dict[str, Any] = Field(default_factory=dict)


class ListAttachmentsResponse(BaseModel):
    attachments: list[AttachmentResource]
    next_page_token: str | None = None


class AttachmentCreate(BaseModel):
    account: str
    attachment_date: date
    original_filename: str
    media_type: str | None = None
    document_url: str | None = None
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class AttachmentUpdate(AttachmentCreate, Conditional):
    pass


class CreateAttachmentRequest(BaseModel):
    attachment: AttachmentCreate


class UpdateAttachmentRequest(BaseModel):
    attachment: AttachmentUpdate
    update_mask: str


class TransactionData(BaseModel):
    transaction_date: date
    payee: str | None = None
    narration: str | None = None
    tags: list[str] = Field(default_factory=list)
    entity_metadata: dict[str, Any] = Field(default_factory=dict)
    import_metadata: ImportMetadata | None = None
    postings: list[PostingPayload]


class TransactionResource(TransactionData, VersionedResource):
    name: str


class TransactionCreate(TransactionData):
    pass


class PostingNormalizePayload(BaseModel):
    account: str | None = None
    units: MoneyValue | NormalizeMoneyValue | None = None
    narration: str | None = None
    cost: MoneyValue | None = None
    price: MoneyValue | NormalizePriceValue | None = None
    entity_metadata: dict[str, Any] = Field(default_factory=dict)


class TransactionNormalizeData(BaseModel):
    transaction_date: date
    payee: str | None = None
    narration: str | None = None
    tags: list[str] = Field(default_factory=list)
    entity_metadata: dict[str, Any] = Field(default_factory=dict)
    import_metadata: ImportMetadata | None = None
    postings: list[PostingNormalizePayload]

    @field_validator("tags")
    @classmethod
    def validate_tags(cls, v: list[str]) -> list[str]:
        for tag in v:
            if not _TAG_RE.match(tag):
                raise ValueError(f"tag '{tag}' must not be empty or contain whitespace")
        return v


class NormalizeTransactionRequest(BaseModel):
    transaction: TransactionNormalizeData


class NormalizeTransactionResponse(BaseModel):
    transaction: TransactionCreate


class CreateAccountRequest(BaseModel):
    account: AccountCreate


class UpdateAccountRequest(BaseModel):
    account: AccountUpdate
    update_mask: str


class ListAccountsResponse(BaseModel):
    accounts: list[AccountResource]
    next_page_token: str | None = None


class CreateCommodityRequest(BaseModel):
    commodity: CommodityCreate


class UpdateCommodityRequest(BaseModel):
    commodity: CommodityUpdate
    update_mask: str


class ListCommoditiesResponse(BaseModel):
    commodities: list[CommodityResource]
    next_page_token: str | None = None


class ListTransactionsResponse(BaseModel):
    transactions: list[TransactionResource]
    next_page_token: str | None = None


class CreateTransactionRequest(BaseModel):
    transaction: TransactionNormalizeData


class TransactionUpdateData(TransactionNormalizeData, Conditional):
    pass


class UpdateTransactionRequest(BaseModel):
    transaction: TransactionUpdateData
    update_mask: str


class DoctorIssue(BaseModel):
    target: str | None = None
    code: str
    severity: str
    message: str
    details: dict[str, str] = Field(default_factory=dict)
    target_summary: dict[str, str] = Field(default_factory=dict)


class DoctorLedgerRequest(BaseModel):
    pass


class DoctorLedgerResponse(BaseModel):
    issues: list[DoctorIssue] = Field(default_factory=list)


class CreatePriceRequest(BaseModel):
    price: PriceCreate


class CreateBalanceAssertionRequest(BaseModel):
    balance_assertion: BalanceAssertionCreate


class UpdateBalanceAssertionRequest(BaseModel):
    balance_assertion: BalanceAssertionUpdate
    update_mask: str


class PadEntry(BaseModel):
    balance_assertion: str
    assertion_date: date
    units: MoneyValue


class PadResponse(BaseModel):
    account: str
    pad_date: date
    entries: list[PadEntry]


class ImporterResource(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str
    plugin_name: str
    display_name: str
    config: dict[str, Any] = Field(default_factory=dict)
    importer_schema: dict[str, Any] = Field(default_factory=dict, alias="schema")
    file_descriptors: list[dict[str, Any]] = Field(default_factory=list)


class ListImportersResponse(BaseModel):
    importers: list[ImporterResource]


class UpdateImporterData(BaseModel):
    config: dict[str, Any] = Field(default_factory=dict)


class UpdateImporterRequest(BaseModel):
    importer: UpdateImporterData
    update_mask: str


class ImportResponse(BaseModel):
    result: ImportResult


class MergeTransactionRequest(BaseModel):
    primary_transaction: str
    secondary_transaction: str
    # When set, the merge is rejected with 409 unless they are the two
    # transactions' current etags.
    primary_etag: str | None = None
    secondary_etag: str | None = None


class SplitTransactionRequest(BaseModel):
    posting_index: int
    split_off_amount: Decimal
    # The remainder posting is always unassigned (no account) — no way to
    # target a different existing account from :split. There is no "set
    # this posting's amount to X" mode either, only "split this much off".
    # Both could be added later if needed.
    # The etag of the TransactionResource this edit was based on. Required:
    # posting_index is only meaningful for a known version.
    etag: str


class UnsplitTransactionRequest(BaseModel):
    posting_index: int
    # The merge target is auto-detected server-side: the first other posting
    # matching posting_index's symbol, cost, price, and weight sign (the
    # match can itself be unassigned). If none matches, an unassigned
    # posting_index is removed outright; an accounted one is rejected
    # (merge_target_not_found) rather than silently discarded. Removing an
    # unassigned posting with no match just reopens the balance gap it was
    # covering — the next persist re-synthesizes an equivalent balancing
    # posting, so the *resulting postings* are unchanged (same accounts,
    # same amounts) — the etag still changes as usual, and any
    # entity_metadata on that specific posting is not carried over.
    # The etag of the TransactionResource this edit was based on. Required:
    # posting_index is only meaningful for a known version.
    etag: str


class QueryLedgerRequest(BaseModel):
    query: str


class QueryColumn(BaseModel):
    name: str
    type: str


class QueryWarning(BaseModel):
    code: str
    message: str
    details: dict[str, str] = Field(default_factory=dict)


class QueryLedgerResponse(BaseModel):
    columns: list[QueryColumn] = Field(default_factory=list)
    rows: list[list[Any]] = Field(default_factory=list)
    warnings: list[QueryWarning] = Field(default_factory=list)
