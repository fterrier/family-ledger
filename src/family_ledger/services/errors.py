from __future__ import annotations

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session


class ServiceError(Exception):
    """A failure the API reports to the client (AIP-193): the HTTP status and
    canonical code come from the class, the reason from `code`."""

    http_status = 500
    status = "INTERNAL"

    def __init__(self, *, code: str, message: str) -> None:
        self.code = code
        self.message = message
        super().__init__(message)


class ValidationError(ServiceError):
    http_status, status = 400, "INVALID_ARGUMENT"


class FailedPreconditionError(ServiceError):
    """The request is valid, but the ledger's state doesn't allow it."""

    http_status, status = 400, "FAILED_PRECONDITION"


class NotFoundError(ServiceError):
    http_status, status = 404, "NOT_FOUND"


class AlreadyExistsError(ServiceError):
    """A create or update collides with a unique key."""

    http_status, status = 409, "ALREADY_EXISTS"


class AbortedError(ServiceError):
    """A concurrency conflict, such as a stale etag (AIP-154)."""

    http_status, status = 409, "ABORTED"


class UnavailableError(ServiceError):
    http_status, status = 503, "UNAVAILABLE"


def commit_or_raise(session: Session, *, flush_only: bool = False) -> None:
    """Commit (or, for a validate_only request, only flush) the session's
    writes, reporting a constraint violation as a service error."""
    try:
        session.flush() if flush_only else session.commit()
    except IntegrityError as exc:
        session.rollback()
        orig = exc.orig
        if getattr(orig, "sqlstate", None) == "23505" or "UNIQUE constraint" in str(orig):
            raise AlreadyExistsError(code="already_exists", message=str(orig)) from exc
        raise FailedPreconditionError(code="integrity_error", message=str(orig)) from exc
