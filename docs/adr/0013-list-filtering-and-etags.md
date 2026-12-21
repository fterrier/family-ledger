# 0013 — AIP-160 List Filtering And Transaction Etags

## Status

Accepted (2026-12-19).

## Context

An audit of the HTTP API against aip.dev (which ADR 0002 says to follow by
default) found three problems that mattered now:

- `GET /transactions` used ad hoc query parameters (`from_date`, `to_date`,
  `account`, `account_name`, `currency`, `last_import`, `order`). AIP-132 and
  AIP-160 call for a single `filter` string and an `order_by`. The web client
  also needed a new filter (transactions with unassigned postings), which would
  have added one more ad hoc parameter.
- `PATCH /transactions/{transaction}` had no concurrency check, so an edit from
  one client silently overwrote a newer edit from another. Only `:split` and
  `:unsplit` checked a version, as an integer `update_time`. AIP-154 names the
  token `etag` (a string), and AIP-142 reserves `update_time` for timestamps.
  The version was also second-precision, so two writes within the same second
  had the same version and a stale request could pass.
- The balance assertion collection was served at `/balance-assertions`, while
  resource names are `balanceAssertions/…`. AIP-122 requires camelCase
  collection identifiers, and a resource name should be its URL path.

The project is not published and all clients (Sheets, mobile, web) live in this
repository, so no backwards compatibility was kept.

## Decision

**Filtering.** `GET /transactions` takes `filter` and `order_by`. The filter is
a documented subset of AIP-160 (parser in `services/filtering.py`, field mapping
in `services/transactions.py`, reference in `docs/specs/backend-api.md`):

- terms joined with `AND` only; no `OR`, `NOT` or implicit AND
- `transaction_date` with `= != < <= > >=`
- `postings.account`, `postings.account_name`, `postings.units.symbol` with
  the `:` has-operator (AIP-160 requires `:` when traversing a repeated
  field). For `account_name`, `:` matches the account and its descendants.
- `postings:(… AND …)` when one posting must satisfy several conditions. AIP-160
  does not define the semantics of a composite on the right of `:`; the EBNF
  allows it, and it keeps the previous "same posting" behavior for account plus
  currency, which the mobile commodity filter relies on.
- implicit properties as documented functions, as AIP-160 requires:
  `has_unassigned_postings()` and `in_last_import()`.
- anything else returns `400 invalid_filter`; a bad `order_by`, `400
  invalid_order_by`.

`order_by` supports `transaction_date [desc]`. `convert` stays: it changes the
representation, not the selection.

**Etags.** Transactions expose an output-only `etag` string instead of
`update_time`. `PATCH` accepts it in the resource (`transaction.etag`), optional
as AIP-154 recommends; when given, the row is locked and a mismatch returns `409
transaction_version_mismatch`. `:split` and `:unsplit` require it, because
`posting_index` only makes sense for a known version. The version behind it is
`max(now in milliseconds, previous + 1)`, so it strictly increases per
transaction without a migration (older second-precision values are smaller).

*Update (migration 0016):* every mutable resource except importers is now
versioned the same way, through one `Versioned` model mixin whose version the
ORM bumps on every change; `update_time` is back as a timestamp (AIP-148)
alongside `etag`; `DELETE` accepts `?etag=`; the mismatch code is
`etag_mismatch`; and `:merge` deletes its two originals in the same commit.

**Balance assertions** are served at `/balanceAssertions`.

## Consequences

Positive:

- One extensible filter syntax instead of a growing list of parameters; new
  needs become documented functions or fields.
- Concurrent edits from different clients are detected instead of lost.

Negative:

- Only a subset of AIP-160 is supported; clients must quote values that
  contain `:` (account names always do).
- The error format, the `/v1` prefix, the request body shape, the optional
  `update_mask` and opaque page tokens were still not AIP-conformant. ADR 0014
  fixed the first three and kept the `/v1` prefix and page tokens as
  deviations.
- Other lists (balance assertions, accounts, …) do not take a `filter` yet;
  the web client filters balance assertions in the browser.
