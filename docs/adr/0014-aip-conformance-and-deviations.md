# 0014 — AIP Conformance And Kept Deviations

## Status

Accepted (2026-12-21).

## Context

ADR 0002 says the API follows aip.dev by default, with explicit deviations.
ADR 0013 fixed filtering and transaction etags, but listed what was still not
conformant: the error format, the request body shape, the required
`update_mask`, page tokens and the `/v1` prefix. A later audit also found that
only transactions had a version, and that merging two transactions took three
requests that could fail halfway.

The project is not published and every client (web, mobile, Sheets) lives in
this repository, so each change updates all clients at once, with no
compatibility period.

## Decision

**Versions (AIP-154, AIP-148).** Every mutable resource except importers has an
output-only `etag` and `update_time`, from one `Versioned` model mixin whose
version the ORM bumps on every change (migration 0016). `PATCH` takes the etag
in the body, `DELETE` as `?etag=`, and a mismatch is `409 ABORTED`.
`:merge` takes both etags and replaces the two transactions in one commit.

**Errors (AIP-193).** Every error response, including malformed requests (400,
not FastAPI's 422), unknown routes and authentication failures, is
`{"error": {"code", "status", "message", "details": [ErrorInfo]}}`
(`api/errors.py`). The service error class sets the canonical `status`: a
unique-key collision is `ALREADY_EXISTS` and a stale etag is `ABORTED` (both
409), a reference to a missing row is `FAILED_PRECONDITION`. The ErrorInfo
`reason` is the service's error code in upper snake case; clients branch on
`reason`.

**Request bodies (AIP-133, AIP-134).** Create and update bodies are the
resource itself. The PATCH `update_mask` is an optional query parameter (`*`
for every field); when it is omitted, the fields present in the body are
written, so a field a client didn't send is never wiped. Fields outside the
mask need not be sent: the service merges the masked fields into the stored
resource and validates the result as a whole (`apply_patch`), so every update
goes through the same per-field writes as before. A resource as returned by
`GET` is a valid body, since output-only fields are ignored.

**Previews (AIP-163).** `PATCH /transactions/{transaction}?validate_only=true`
replaces the `:normalize` custom method: it runs the real update, every check
and balance filling included, then rolls back and returns what would have been
stored. A preview can no longer drift from a save, and the separate request and
response shapes are gone. The price: the rollback only undoes database writes,
so the transaction update path must stay free of side effects outside the
database (external calls, caches, files). A preview also briefly holds the
row lock of its etag check; it returns the stored `etag` and `update_time`,
since the previewed version is never stored. Transaction creates and updates
take `validate_only` (a create preview answers `200`, as nothing was created);
other methods can add it when a client needs it.

**Pagination (AIP-158).** An unset or zero `page_size` means the default and a
negative one is an error. `next_page_token` is `""` on the last page.

## Kept deviations

Each is a deliberate choice for a single-user, unpublished API. Revisit one if
that changes.

- **No `/v1` path prefix** (AIP-185). Adding it would break every script and
  dashboard that calls the API (for example `investment-roi`) for no gain while
  there is one version and one user.
- **Transparent page tokens** (AIP-158 wants them opaque). They are base64
  offsets: simple, stateless, and only the server's own clients use them.
- **Server-assigned resource names**. Creates take no `{resource}_id`
  (AIP-133 recommends one). Names are opaque stable keys (ADR 0002), and
  imports are deduplicated on source ids instead (ADR 0004).
- **`201 Created` and `204 No Content`** status codes instead of AIP's
  `200`, as FastAPI clients conventionally expect.
- **Synchronous `:import`** (AIP-151 calls for a long-running operation past
  about 10 seconds). Imports are interactive and finish within a request.
- **No `create_time`** (AIP-148 makes it optional). Nothing needs it yet.
- **Importers have no etag**. Their configuration is edited by one person
  from one place.
- **Sheets writes non-transaction resources without an etag**. Only the
  transactions sheet has an etag column, so edits there are conditional, but
  accounts, commodities, prices, balance assertions and attachments edited
  from Sheets are not.

## Consequences

Positive:

- One error shape, one body shape and one versioning mechanism across every
  resource; clients have one place each to parse errors and paginate.
- Concurrent edits are detected on every resource, from the web and mobile
  clients.

Negative:

- Every client changed at once; anything outside this repository that calls
  the API must follow (the deviations above keep that to the error and body
  shapes).
- The kept deviations mean the API is close to, not exactly, AIP-conformant.
