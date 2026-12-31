from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from starlette.datastructures import UploadFile

from family_ledger.api._helpers import DbSession, UpdateMask
from family_ledger.api.auth import require_api_token
from family_ledger.api.schemas import (
    ImporterResource,
    ImportResponse,
    ListImportersResponse,
    UpdateImporterData,
)
from family_ledger.config import Settings, get_settings
from family_ledger.services import importer as importer_service
from family_ledger.services.errors import ValidationError

router = APIRouter(dependencies=[Depends(require_api_token)])

AppSettings = Annotated[Settings, Depends(get_settings)]


@router.get("/importers", response_model=ListImportersResponse)
def list_importers(session: DbSession) -> ListImportersResponse:
    return importer_service.list_importers(session)


@router.get("/importers/{importer:path}", response_model=ImporterResource)
def get_importer(importer: str, session: DbSession) -> ImporterResource:
    return importer_service.get_importer_resource(session, importer.removeprefix("importers/"))


@router.patch("/importers/{importer:path}", response_model=ImporterResource)
def update_importer(
    importer: str,
    body: UpdateImporterData,
    session: DbSession,
    update_mask: UpdateMask = None,
) -> ImporterResource:
    plugin_name = importer.removeprefix("importers/")
    return importer_service.update_importer_config(
        session,
        plugin_name,
        body,
        update_mask,
    )


@router.post("/importers/{importer:path}:import", response_model=ImportResponse)
async def run_import(
    importer: str,
    session: DbSession,
    settings: AppSettings,
    request: Request,
) -> ImportResponse:
    plugin_name = importer.removeprefix("importers/")
    form = await request.form()

    config_override_raw = form.get("config_override")

    files: dict[str, bytes] = {}
    for key, value in form.multi_items():
        if isinstance(value, UploadFile):
            if key in files:
                raise ValidationError(
                    code="too_many_files",
                    message=f"One file per field: {key!r} was sent more than once.",
                )
            files[key] = await value.read()
            if value.filename:
                files[f"__filename__{key}__"] = value.filename.encode()

    result = importer_service.execute_import(
        session,
        plugin_name,
        files,
        str(config_override_raw) if config_override_raw is not None else None,
        settings,
    )
    return ImportResponse(result=result)
