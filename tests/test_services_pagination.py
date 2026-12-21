from __future__ import annotations

import pytest

from family_ledger.services import pagination as pagination_service
from family_ledger.services.errors import ValidationError as LedgerValidationError


def test_normalize_page_size_zero_or_omitted_means_the_default() -> None:
    # AIP-158: an unset (0) page_size must not be an error.
    assert pagination_service.normalize_page_size(0) == pagination_service.DEFAULT_PAGE_SIZE
    assert pagination_service.normalize_page_size(None) == pagination_service.DEFAULT_PAGE_SIZE


def test_normalize_page_size_raises_for_negative() -> None:
    with pytest.raises(LedgerValidationError):
        pagination_service.normalize_page_size(-1)


def test_the_last_page_has_an_empty_next_page_token() -> None:
    # AIP-158: an empty next_page_token is the only end-of-collection signal.
    from family_ledger.api.schemas import ListAccountsResponse

    assert ListAccountsResponse(accounts=[]).next_page_token == ""


def test_decode_page_token_raises_for_garbage() -> None:
    with pytest.raises(LedgerValidationError) as exc_info:
        pagination_service.decode_page_token("!!!not-base64!!!")

    assert exc_info.value.code == "invalid_page_token"


def test_decode_page_token_raises_for_negative_offset() -> None:
    from base64 import urlsafe_b64encode

    token = urlsafe_b64encode(b"-5").decode()
    with pytest.raises(LedgerValidationError) as exc_info:
        pagination_service.decode_page_token(token)

    assert exc_info.value.code == "invalid_page_token"
