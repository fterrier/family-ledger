"""Every error response in the AIP-193 shape:

{"error": {"code": 404, "status": "NOT_FOUND", "message": "...",
           "details": [{"@type": "type.googleapis.com/google.rpc.ErrorInfo",
                        "reason": "TRANSACTION_NOT_FOUND", "domain": "family-ledger",
                        "metadata": {}}]}}
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException

from family_ledger.services.errors import ServiceError

DOMAIN = "family-ledger"
# Canonical codes (google.rpc.Code) for HTTP statuses the framework itself
# returns. 405 is UNIMPLEMENTED, as grpc-gateway maps a method a path doesn't
# have; other statuses fall back to INVALID_ARGUMENT (4xx) or INTERNAL (5xx).
STATUSES = {
    401: "UNAUTHENTICATED",
    404: "NOT_FOUND",
    405: "UNIMPLEMENTED",
}


class ErrorInfo(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    type: str = Field(alias="@type", examples=["type.googleapis.com/google.rpc.ErrorInfo"])
    reason: str = Field(examples=["ETAG_MISMATCH"])
    domain: str = Field(examples=[DOMAIN])
    metadata: dict[str, str]


class Status(BaseModel):
    code: int = Field(examples=[409])
    status: str = Field(examples=["ABORTED"])
    message: str
    details: list[ErrorInfo]


class ErrorResponse(BaseModel):
    """Every error response (AIP-193)."""

    error: Status


def error_response(
    code: int, status: str, reason: str, message: str, headers: Mapping[str, str] | None = None
) -> JSONResponse:
    info = {
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        "reason": reason,
        "domain": DOMAIN,
        "metadata": {},
    }
    body = {"error": {"code": code, "status": status, "message": message, "details": [info]}}
    return JSONResponse(body, status_code=code, headers=headers)


def _service_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ServiceError)
    return error_response(exc.http_status, exc.status, exc.code.upper(), exc.message)


def _invalid_request(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    problems = [
        f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}" for error in exc.errors()
    ]
    return error_response(400, "INVALID_ARGUMENT", "INVALID_REQUEST", "; ".join(problems))


def _http_error(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, HTTPException)
    code = exc.status_code
    status = STATUSES.get(code, "INVALID_ARGUMENT" if code < 500 else "INTERNAL")
    return error_response(code, status, status, exc.detail, exc.headers)


def _internal(_request: Request, _exc: Exception) -> JSONResponse:
    # Starlette logs the exception; the client only learns that it failed.
    return error_response(500, "INTERNAL", "INTERNAL", "Internal error")


def _document_errors(app: FastAPI) -> None:
    """Make the OpenAPI schema describe ErrorResponse instead of FastAPI's 422."""
    generate = app.openapi

    def openapi() -> dict[str, Any]:
        schema = generate()
        for path in schema["paths"].values():
            for operation in path.values():
                operation["responses"].pop("422", None)
        for name in ("HTTPValidationError", "ValidationError"):
            schema["components"]["schemas"].pop(name, None)
        return schema

    app.openapi = openapi


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ServiceError, _service_error)
    app.add_exception_handler(RequestValidationError, _invalid_request)
    app.add_exception_handler(HTTPException, _http_error)
    app.add_exception_handler(Exception, _internal)
    _document_errors(app)
