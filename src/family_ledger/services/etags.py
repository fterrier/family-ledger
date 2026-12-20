"""Optimistic concurrency with etags (AIP-154), for every Versioned resource."""

from __future__ import annotations

from sqlalchemy.orm import Session

from family_ledger.models.ledger import Versioned
from family_ledger.services.errors import ConflictError


def check_etag(session: Session, row: Versioned, etag: str | None) -> None:
    """Lets a write sent with an etag go ahead only if it is the row's current
    one; a write without one is unconditional. Call it before changing the row:
    the row is re-read under a lock (Postgres), so a write committed in between
    is caught."""
    if not etag:  # an empty etag is an unset one (AIP field semantics)
        return
    session.refresh(row, with_for_update=True)
    if etag != row.etag:
        raise ConflictError(
            code="etag_mismatch",
            message=(
                f"{row.name} was modified since etag {etag}; current etag is {row.etag}."
                " Reload it and retry."
            ),
        )
