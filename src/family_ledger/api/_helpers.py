from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Query
from sqlalchemy.orm import Session

from family_ledger.db import get_db_session

DbSession = Annotated[Session, Depends(get_db_session)]
# AIP-134: the fields to write; omitted, the fields present in the body.
UpdateMask = Annotated[
    str | None,
    Query(description="Comma-separated fields to write; defaults to the fields sent."),
]
