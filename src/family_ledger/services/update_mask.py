from __future__ import annotations

from collections.abc import Collection
from typing import TypeVar

import pydantic
from pydantic import BaseModel

from family_ledger.services.errors import ValidationError

Resource = TypeVar("Resource", bound=BaseModel)


def parse_update_mask(
    update_mask: str | None, allowed: Collection[str], sent: Collection[str] = ()
) -> frozenset[str]:
    """Return the fields a PATCH writes, validated against `allowed` (AIP-134).

    An omitted mask means the updatable fields present in the body (`sent`), so a
    field the client didn't send is never wiped; `*` means every field.
    """
    if update_mask is None:
        fields = frozenset(sent) & frozenset(allowed)
        if not fields:
            raise ValidationError(
                code="invalid_update_mask",
                message=f"The body has no updatable field. Allowed: {', '.join(sorted(allowed))}.",
            )
        return fields
    fields = frozenset(field.strip() for field in update_mask.split(",")) - {""}
    if fields == {"*"}:
        return frozenset(allowed)
    if not fields:
        raise ValidationError(
            code="invalid_update_mask",
            message="update_mask must name at least one field.",
        )
    unknown = fields - set(allowed)
    if unknown:
        raise ValidationError(
            code="invalid_update_mask",
            message=(
                f"Unknown update_mask field(s): {', '.join(sorted(unknown))}."
                f" Allowed: {', '.join(sorted(allowed))}."
            ),
        )
    return fields


def apply_patch(
    current: BaseModel, patch: BaseModel, mask: Collection[str], model: type[Resource]
) -> Resource:
    """The resource after a PATCH, validated as `model` (AIP-134).

    A field in the mask takes the body's value, or is cleared to its default when
    the body leaves it out (a required one is then an error); every other field
    keeps its current value.
    """
    values = current.model_dump()
    sent = patch.model_dump(include=set(mask), exclude_unset=True)
    for field in mask:
        values.pop(field, None)
    values.update(sent)
    try:
        return model.model_validate(values)
    except pydantic.ValidationError as exc:
        problems = "; ".join(
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()
        )
        raise ValidationError(code="invalid_request", message=problems) from exc
