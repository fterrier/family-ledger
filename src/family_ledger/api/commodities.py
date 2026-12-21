from __future__ import annotations

from fastapi import APIRouter, Depends, status

from family_ledger.api._helpers import DbSession, UpdateMask
from family_ledger.api.auth import require_api_token
from family_ledger.api.schemas import (
    CommodityCreate,
    CommodityResource,
    CommodityUpdate,
    ListCommoditiesResponse,
)
from family_ledger.services import commodities as commodities_service

router = APIRouter(dependencies=[Depends(require_api_token)])


@router.get("/commodities", response_model=ListCommoditiesResponse)
def list_commodities(
    session: DbSession,
    page_size: int | None = None,
    page_token: str | None = None,
) -> ListCommoditiesResponse:
    return commodities_service.list_commodities_page(
        session,
        page_size=page_size,
        page_token=page_token,
    )


@router.post(
    "/commodities",
    response_model=CommodityResource,
    status_code=status.HTTP_201_CREATED,
)
def create_commodity(body: CommodityCreate, session: DbSession) -> CommodityResource:
    return commodities_service.create_commodity(session, body)


@router.get("/commodities/{commodity:path}", response_model=CommodityResource)
def get_commodity(commodity: str, session: DbSession) -> CommodityResource:
    return commodities_service.get_commodity_by_name(session, commodity)


@router.patch("/commodities/{commodity:path}", response_model=CommodityResource)
def update_commodity(
    commodity: str,
    body: CommodityUpdate,
    session: DbSession,
    update_mask: UpdateMask = None,
) -> CommodityResource:
    return commodities_service.update_commodity(
        session,
        commodity,
        body,
        update_mask,
    )


@router.delete("/commodities/{commodity:path}", status_code=status.HTTP_204_NO_CONTENT)
def delete_commodity(commodity: str, session: DbSession, etag: str | None = None) -> None:
    commodities_service.delete_commodity(session, commodity, etag)
