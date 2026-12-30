from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from family_ledger.api._helpers import DbSession, UpdateMask
from family_ledger.api.auth import require_api_token
from family_ledger.api.schemas import (
    ListPricesResponse,
    PriceCreate,
    PriceResource,
    PriceUpdate,
)
from family_ledger.services import prices as prices_service
from family_ledger.services.prices import PRICE_FILTER_HELP

router = APIRouter(dependencies=[Depends(require_api_token)])


@router.get("/prices", response_model=ListPricesResponse)
def list_prices(
    session: DbSession,
    page_size: int | None = None,
    page_token: str | None = None,
    filter: Annotated[
        str | None, Query(description=f"AIP-160 filter (subset). {PRICE_FILTER_HELP}")
    ] = None,
    order_by: Annotated[
        str | None, Query(description="AIP-132 ordering: `price_date [desc]`.")
    ] = None,
) -> ListPricesResponse:
    return prices_service.list_prices_page(
        session,
        page_size=page_size,
        page_token=page_token,
        filter=filter,
        order_by=order_by,
    )


@router.post(
    "/prices",
    response_model=PriceResource,
    status_code=status.HTTP_201_CREATED,
)
def create_price(body: PriceCreate, session: DbSession) -> PriceResource:
    return prices_service.create_price(session, body)


@router.get("/prices/{price:path}", response_model=PriceResource)
def get_price(price: str, session: DbSession) -> PriceResource:
    return prices_service.get_price_by_name(session, price)


@router.patch("/prices/{price:path}", response_model=PriceResource)
def update_price(
    price: str,
    body: PriceUpdate,
    session: DbSession,
    update_mask: UpdateMask = None,
) -> PriceResource:
    return prices_service.update_price(session, price, body, update_mask)


@router.delete("/prices/{price:path}", status_code=status.HTTP_204_NO_CONTENT)
def delete_price(price: str, session: DbSession, etag: str | None = None) -> None:
    prices_service.delete_price(session, price, etag)
