from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, UploadFile, status

from family_ledger.api._helpers import DbSession, UpdateMask
from family_ledger.api.auth import require_api_token
from family_ledger.api.schemas import (
    AttachmentCreate,
    AttachmentResource,
    AttachmentUpdate,
    ListAttachmentsResponse,
)
from family_ledger.config import Settings, get_settings
from family_ledger.services import attachments as attachment_service

router = APIRouter(dependencies=[Depends(require_api_token)])

AppSettings = Annotated[Settings, Depends(get_settings)]


@router.get("/attachments", response_model=ListAttachmentsResponse)
def list_attachments(
    session: DbSession,
    page_size: int | None = None,
    page_token: str | None = None,
) -> ListAttachmentsResponse:
    return attachment_service.list_attachments_page(
        session,
        page_size=page_size,
        page_token=page_token,
    )


@router.get("/attachments/{attachment:path}", response_model=AttachmentResource)
def get_attachment(attachment: str, session: DbSession) -> AttachmentResource:
    return attachment_service.get_attachment_by_name(session, attachment)


@router.post(
    "/attachments",
    response_model=AttachmentResource,
    status_code=status.HTTP_201_CREATED,
)
def create_attachment(
    session: DbSession,
    body: AttachmentCreate,
) -> AttachmentResource:
    return attachment_service.create_attachment(
        session,
        account=body.account,
        attachment_date=body.attachment_date,
        original_filename=body.original_filename,
        media_type=body.media_type,
        document_url=body.document_url,
        entity_metadata=body.entity_metadata,
    )


@router.patch("/attachments/{attachment:path}", response_model=AttachmentResource)
def update_attachment(
    attachment: str,
    body: AttachmentUpdate,
    session: DbSession,
    update_mask: UpdateMask = None,
) -> AttachmentResource:
    return attachment_service.update_attachment(session, attachment, body, update_mask)


@router.delete("/attachments/{attachment:path}", status_code=status.HTTP_204_NO_CONTENT)
def delete_attachment(attachment: str, session: DbSession, etag: str | None = None) -> None:
    attachment_service.delete_attachment(session, attachment, etag)


@router.post(
    "/attachments/{attachment:path}:upload",
    response_model=AttachmentResource,
    status_code=status.HTTP_202_ACCEPTED,
)
def upload_attachment(
    attachment: str,
    session: DbSession,
    settings: AppSettings,
    file: Annotated[UploadFile, File()],
    title: Annotated[str | None, Form()] = None,
) -> AttachmentResource:
    return attachment_service.upload_attachment(
        session,
        settings,
        attachment_name=attachment,
        file_data=file.file.read(),
        media_type=file.content_type,
        title=title,
    )
