from __future__ import annotations

import time
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    Text,
    UniqueConstraint,
    event,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, Session, mapped_column, relationship

from family_ledger.models.base import Base

json_type = JSON().with_variant(JSONB, "postgresql")
id_type = BigInteger().with_variant(Integer, "sqlite")


def next_version(previous: int | None = None) -> int:
    """The next value of a Versioned row's updated_at: the current time in
    epoch milliseconds, but always strictly greater than the previous version,
    so two writes within the same millisecond (or after a clock step back)
    still produce different etags."""
    return max(time.time_ns() // 1_000_000, (previous or 0) + 1)


class Versioned:
    """A resource with an etag (AIP-154) and update_time (AIP-148), both
    derived from `updated_at`, which every change bumps automatically (see
    _bump_versions): no service has to remember to."""

    updated_at: Mapped[int] = mapped_column(BigInteger, default=next_version)
    if TYPE_CHECKING:
        name: str

    @property
    def etag(self) -> str:
        return f'"{self.updated_at}"'

    @property
    def update_time(self) -> datetime:
        return datetime.fromtimestamp(self.updated_at / 1000, tz=timezone.utc)


@event.listens_for(Session, "before_flush")
def _bump_versions(session: Session, _context: object, _instances: object) -> None:
    """Bumps the version of every changed Versioned row (each once per flush).
    A transaction's postings are part of it, so adding, removing or editing one
    bumps the transaction; other collections (an account's postings) are not."""
    changed: set[Versioned] = {
        row
        for row in session.dirty
        if isinstance(row, Versioned) and session.is_modified(row, include_collections=False)
    }
    for row in (*session.new, *session.dirty, *session.deleted):
        if isinstance(row, Posting) and row.transaction is not None:
            changed.add(row.transaction)
    for row in changed:
        if row not in session.new:
            row.updated_at = next_version(row.updated_at)


class Account(Versioned, Base):
    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint(
            "effective_end_date IS NULL OR effective_end_date >= effective_start_date",
            name="accounts_effective_date_range_check",
        ),
    )

    id: Mapped[int] = mapped_column(id_type, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    account_name: Mapped[str] = mapped_column(Text, unique=True)
    effective_start_date: Mapped[date] = mapped_column(Date)
    effective_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    entity_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)

    postings: Mapped[list[Posting]] = relationship(back_populates="account")
    balance_assertions: Mapped[list[BalanceAssertion]] = relationship(back_populates="account")
    attachments: Mapped[list[Attachment]] = relationship(back_populates="account")


class Commodity(Versioned, Base):
    __tablename__ = "commodities"

    id: Mapped[int] = mapped_column(id_type, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    symbol: Mapped[str] = mapped_column(Text, unique=True)
    ticker: Mapped[str | None] = mapped_column(Text, nullable=True)
    entity_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)


class Transaction(Versioned, Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(id_type, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    transaction_date: Mapped[date] = mapped_column(Date)
    payee: Mapped[str | None] = mapped_column(Text, nullable=True)
    narration: Mapped[str | None] = mapped_column(Text, nullable=True)
    entity_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)
    source_native_ids: Mapped[list[str]] = mapped_column(json_type, default=list)
    import_timestamp: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    tags: Mapped[list[str]] = mapped_column(json_type, default=list)

    postings: Mapped[list[Posting]] = relationship(
        back_populates="transaction",
        cascade="all, delete-orphan",
        order_by="Posting.posting_order",
    )


class Posting(Base):
    __tablename__ = "postings"
    __table_args__ = (
        UniqueConstraint("transaction_id", "posting_order", name="postings_transaction_order_key"),
        CheckConstraint(
            "(cost_per_unit IS NULL) = (cost_symbol IS NULL)",
            name="postings_cost_pair_check",
        ),
        CheckConstraint(
            "(price_per_unit IS NULL) = (price_symbol IS NULL)",
            name="postings_price_pair_check",
        ),
    )

    id: Mapped[int] = mapped_column(id_type, primary_key=True, autoincrement=True)
    transaction_id: Mapped[int] = mapped_column(ForeignKey("transactions.id", ondelete="CASCADE"))
    # Null represents an unassigned posting — e.g. the not-yet-categorized
    # remainder of a :split, or a balancing posting persist_transaction
    # appends automatically when the rest of a transaction doesn't sum to
    # zero (see services/transactions.py) — deliberately excluded from
    # doctor's balance computation (see services/transaction_balancing.py).
    account_id: Mapped[int | None] = mapped_column(
        ForeignKey("accounts.id", ondelete="RESTRICT"), nullable=True
    )
    posting_order: Mapped[int] = mapped_column(Integer)
    units_amount: Mapped[Decimal] = mapped_column(Numeric)
    units_symbol: Mapped[str] = mapped_column(Text)
    narration: Mapped[str | None] = mapped_column(Text, nullable=True)
    cost_per_unit: Mapped[Decimal | None] = mapped_column(Numeric, nullable=True)
    cost_symbol: Mapped[str | None] = mapped_column(Text, nullable=True)
    price_per_unit: Mapped[Decimal | None] = mapped_column(Numeric, nullable=True)
    price_symbol: Mapped[str | None] = mapped_column(Text, nullable=True)
    entity_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)

    transaction: Mapped[Transaction] = relationship(back_populates="postings")
    account: Mapped[Account | None] = relationship(back_populates="postings")


class Price(Versioned, Base):
    __tablename__ = "prices"
    __table_args__ = (
        UniqueConstraint("price_date", "base_symbol", "quote_symbol", name="prices_date_pair_key"),
    )

    id: Mapped[int] = mapped_column(id_type, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    price_date: Mapped[date] = mapped_column(Date)
    base_symbol: Mapped[str] = mapped_column(Text)
    quote_symbol: Mapped[str] = mapped_column(Text)
    price_per_unit: Mapped[Decimal] = mapped_column(Numeric)
    entity_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)


class BalanceAssertion(Versioned, Base):
    __tablename__ = "balance_assertions"
    __table_args__ = (
        UniqueConstraint(
            "assertion_date",
            "account_id",
            "symbol",
            name="balance_assertions_date_account_symbol_key",
        ),
    )

    id: Mapped[int] = mapped_column(id_type, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    assertion_date: Mapped[date] = mapped_column(Date)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="RESTRICT"))
    amount: Mapped[Decimal] = mapped_column(Numeric)
    symbol: Mapped[str] = mapped_column(Text)
    entity_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)

    account: Mapped[Account] = relationship(back_populates="balance_assertions")


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Attachment(Versioned, Base):
    __tablename__ = "attachments"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending_upload', 'pending_storage', 'stored', 'failed', 'timed_out')",
            name="attachments_status_check",
        ),
        UniqueConstraint(
            "account_id",
            "original_filename",
            "attachment_date",
            name="attachments_account_filename_date_key",
        ),
    )

    STATUS_PENDING_UPLOAD = "pending_upload"
    STATUS_PENDING_STORAGE = "pending_storage"
    STATUS_STORED = "stored"
    STATUS_FAILED = "failed"
    STATUS_TIMED_OUT = "timed_out"

    RETRYABLE_STATUSES = {STATUS_PENDING_UPLOAD, STATUS_FAILED, STATUS_TIMED_OUT}

    id: Mapped[int] = mapped_column(id_type, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(Text, unique=True)
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="RESTRICT"))
    attachment_date: Mapped[date] = mapped_column(Date)
    original_filename: Mapped[str] = mapped_column(Text)
    media_type: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(Text)
    document_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    storage_backend: Mapped[str] = mapped_column(Text)
    storage_deadline_at: Mapped[datetime] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    entity_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)
    storage_metadata: Mapped[dict[str, Any]] = mapped_column(json_type, default=dict)

    account: Mapped[Account] = relationship(back_populates="attachments")
