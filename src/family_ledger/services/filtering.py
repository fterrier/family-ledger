"""A documented subset of AIP-160 filtering and AIP-132 ordering.

Supported filter grammar (anything else is rejected with ``invalid_filter``)::

    filter      := term { "AND" term }
    term        := call | restriction | composite
    call        := IDENT "(" ")"
    restriction := FIELD OP VALUE            OP: = != < <= > >= :
    composite   := FIELD ":" "(" restriction { "AND" restriction } ")"
    VALUE       := "quoted string" | bare-token

``OR``, ``NOT``/``-`` and implicit AND (juxtaposed terms) are not supported.
Which fields, operators and functions are allowed is decided by each List
method; this module parses, and builds the conditions several List methods
share (a date field).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from typing import Any

from family_ledger.services.errors import ValidationError


@dataclass(frozen=True)
class Restriction:
    field: str
    op: str
    value: str


@dataclass(frozen=True)
class Composite:
    """``field:(...)``: one element of a repeated field satisfies all restrictions."""

    field: str
    restrictions: list[Restriction]


@dataclass(frozen=True)
class Call:
    name: str


Term = Restriction | Composite | Call

_TOKEN = re.compile(
    r"""\s*(?:
        (?P<string>"(?:[^"\\]|\\.)*")
      | (?P<op><=|>=|!=|=|<|>|:)
      | (?P<paren>[()])
      | (?P<word>[A-Za-z0-9_.\-]+)
      | (?P<bad>\S)
    )""",
    re.VERBOSE,
)
_FIELD = re.compile(r"[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*")
_RESERVED = {"AND", "OR", "NOT"}


def invalid_filter(message: str) -> ValidationError:
    return ValidationError(code="invalid_filter", message=message)


def _tokenize(text: str) -> list[tuple[str, str]]:
    tokens: list[tuple[str, str]] = []
    position = 0
    while position < len(text):
        match = _TOKEN.match(text, position)
        if match is None:  # only trailing whitespace is left
            break
        position = match.end()
        kind = match.lastgroup
        if kind is None:
            continue
        value = match.group(kind)
        if kind == "bad":
            raise invalid_filter(f"Unexpected character {value!r} in filter.")
        if kind == "string":
            value = re.sub(r"\\(.)", r"\1", value[1:-1])
        tokens.append((kind, value))
    return tokens


class _Parser:
    def __init__(self, text: str) -> None:
        self.tokens = _tokenize(text)
        self.position = 0

    def peek(self) -> tuple[str, str] | None:
        return self.tokens[self.position] if self.position < len(self.tokens) else None

    def take(self, kind: str, value: str | None = None) -> str:
        token = self.peek()
        if token is None or token[0] != kind or (value is not None and token[1] != value):
            found = "end of filter" if token is None else repr(token[1])
            raise invalid_filter(f"Expected {value or kind} in filter, found {found}.")
        self.position += 1
        return token[1]

    def field(self) -> str:
        name = self.take("word")
        if name in _RESERVED:
            raise invalid_filter(f"{name} is not supported in filters.")
        if not _FIELD.fullmatch(name):
            raise invalid_filter(f"{name!r} is not a field name.")
        return name

    def value(self) -> str:
        token = self.peek()
        if token is None or token[0] not in ("string", "word") or token[1] in _RESERVED:
            raise invalid_filter("Expected a value in filter.")
        self.position += 1
        return token[1]

    def restriction(self, name: str) -> Restriction:
        return Restriction(name, self.take("op"), self.value())

    def term(self) -> Term:
        name = self.field()
        token = self.peek()
        if token == ("paren", "("):
            self.position += 1
            self.take("paren", ")")
            return Call(name)
        if token == ("op", ":") and self.tokens[self.position + 1 : self.position + 2] == [
            ("paren", "(")
        ]:
            self.position += 2
            restrictions = [self.restriction(self.field())]
            while self.peek() == ("word", "AND"):
                self.position += 1
                restrictions.append(self.restriction(self.field()))
            self.take("paren", ")")
            return Composite(name, restrictions)
        return self.restriction(name)

    def parse(self) -> list[Term]:
        if not self.tokens:
            return []
        terms = [self.term()]
        while self.peek() is not None:
            self.take("word", "AND")
            terms.append(self.term())
        return terms


def parse_filter(text: str | None) -> list[Term]:
    """Parses an AIP-160 filter (supported subset) into AND-ed terms."""
    return _Parser(text or "").parse()


def parse_order_by(text: str | None, *, allowed: set[str]) -> list[tuple[str, bool]]:
    """Parses an AIP-132 ``order_by`` into ``(field, descending)`` pairs."""
    result: list[tuple[str, bool]] = []
    for part in (text or "").split(","):
        words = part.split()
        if not words:
            continue
        if words[0] not in allowed or len(words) > 2 or words[1:] not in ([], ["desc"]):
            raise ValidationError(
                code="invalid_order_by",
                message=(
                    f"Unsupported order_by {part.strip()!r}. Allowed: "
                    + ", ".join(f"{field} [desc]" for field in sorted(allowed))
                    + "."
                ),
            )
        result.append((words[0], len(words) == 2))
    return result


_DATE_OPS = {
    "=": lambda c, v: c == v,
    "!=": lambda c, v: c != v,
    "<": lambda c, v: c < v,
    "<=": lambda c, v: c <= v,
    ">": lambda c, v: c > v,
    ">=": lambda c, v: c >= v,
}


def date_condition(column: Any, restriction: Restriction) -> Any:
    """The condition a restriction on a date field (``= != < <= > >=``, a
    YYYY-MM-DD value) puts on its ``column``."""
    if restriction.op not in _DATE_OPS:
        raise invalid_filter(f"{restriction.field} does not support {restriction.op!r}.")
    try:
        value = date.fromisoformat(restriction.value)
    except ValueError as exc:
        raise invalid_filter(
            f"{restriction.field} needs a YYYY-MM-DD date, not {restriction.value!r}."
        ) from exc
    return _DATE_OPS[restriction.op](column, value)
