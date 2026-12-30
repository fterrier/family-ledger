# Backend API

## General Rules

- `GET /healthz` is open
- all other routes require `Authorization: Bearer <token>`
- dates use `YYYY-MM-DD`
- decimal values are serialized as strings
- every error, a malformed request or an unknown route included, has the AIP-193 shape (`api/errors.py`):

```json
{
  "error": {
    "code": 409,
    "status": "ABORTED",
    "message": "transactions/txn_x was modified since etag \"1\"; ...",
    "details": [
      {
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        "reason": "ETAG_MISMATCH",
        "domain": "family-ledger",
        "metadata": {}
      }
    ]
  }
}
```

  `status` is the canonical code and `reason` the specific cause; clients branch on `reason`. The statuses used:

  | HTTP | `status` | When |
  |---|---|---|
  | 400 | `INVALID_ARGUMENT` | a malformed request (`INVALID_REQUEST`, also for what FastAPI would report as 422) or a value the service rejects |
  | 400 | `FAILED_PRECONDITION` | the ledger's state forbids the write, e.g. a reference to a row that doesn't exist (`INTEGRITY_ERROR`) |
  | 401 | `UNAUTHENTICATED` | missing or wrong token |
  | 404 | `NOT_FOUND` | unknown resource or route |
  | 405 | `UNIMPLEMENTED` | a method the route doesn't have |
  | 409 | `ALREADY_EXISTS` | a create or update collides with a unique key (`ALREADY_EXISTS`) |
  | 409 | `ABORTED` | a stale etag (`ETAG_MISMATCH`) |
  | 500 | `INTERNAL` | an unexpected failure; details are logged, not returned |
  | 503 | `UNAVAILABLE` | a dependency (Paperless) is down |

  The OpenAPI schema documents this as the `default` response (`ErrorResponse`).

- list endpoints take `page_size` and `page_token` (AIP-158): an unset or `0` `page_size` is the default (50), the maximum is 100, a negative one is `400 INVALID_PAGE_SIZE`. `next_page_token` is `""` on the last page.

## Consistent Create Semantics

All standard create endpoints share the same shape:

- method: `POST /{collection}`
- body: the resource itself (AIP-133), e.g. `{"account_name": "Assets:Bank", "effective_start_date": "2020-01-01"}`; output-only fields (`name`, `etag`, `update_time`, …) are ignored
- success: `201 Created` with the created resource
- duplicate: `409 ALREADY_EXISTS`

The duplicate check is enforced by a database unique constraint. The unique keys are:

| Entity | Unique key |
|---|---|
| Account | `account_name` |
| Commodity | `symbol` |
| Transaction | `source_native_id` (when present; partial unique index) |
| Price | `(price_date, base_symbol, quote_symbol)` |
| Balance assertion | `(assertion_date, account, symbol)` |
| Attachment | `(account, original_filename, attachment_date)` |

Custom methods on existing resources (`:upload`, `:pad`, `:import`) do not follow this create pattern and have their own documented semantics.

## Health

- `GET /healthz`

Response:

```json
{
  "status": "ok"
}
```

## Updates (PATCH)

A `PATCH` body is the resource itself (AIP-134); the optional `update_mask` query parameter is a comma-separated list of the fields to write, e.g. `PATCH /transactions/txn_x?update_mask=payee`, or `*` for every field. Only the masked fields change; every other field keeps its stored value, whatever the body says, and need not be sent. A masked field left out of the body is cleared to its default (a required one is `400 INVALID_REQUEST`). Without a mask, the fields present in the body are written, so a field a client didn't send is never wiped (for example a transaction's `import_metadata`, which the importers dedupe on). A mask naming a field the resource doesn't allow, an empty mask, or no mask with no updatable field in the body is `400 INVALID_UPDATE_MASK`. A resource as returned by `GET` is a valid body: its output-only fields are ignored.

Updatable fields per resource:

| Resource | `update_mask` fields |
|---|---|
| account | `account_name`, `effective_start_date`, `effective_end_date`, `entity_metadata` |
| commodity | `symbol`, `ticker`, `entity_metadata` |
| price | `price_date`, `base_symbol`, `quote`, `entity_metadata` |
| transaction | `transaction_date`, `payee`, `narration`, `tags`, `entity_metadata`, `import_metadata`, `postings` |
| balance assertion | `assertion_date`, `account`, `amount`, `entity_metadata` |
| attachment | `account`, `attachment_date`, `original_filename`, `media_type`, `document_url`, `entity_metadata` |
| importer | `config` |

The service merges the masked fields into the stored resource and validates the result as a whole resource (`apply_patch` in `services/update_mask.py`).

## Versions (etags)

Every resource except importers carries two output-only fields that change whenever the stored resource changes: `etag` (AIP-154), an opaque quoted string, and `update_time` (AIP-148). A write can be made conditional on the version it was based on: `PATCH` takes the etag in the resource body, `DELETE` as `?etag=`, and `:merge` as `primary_etag`/`secondary_etag`. A stale etag is rejected with `409 ABORTED` (reason `ETAG_MISMATCH`) and nothing is written; without one (or with an empty one) the write is unconditional. Creates take no etag. `:split` and `:unsplit` require it, since `posting_index` is only meaningful for a known version.

The version is bumped automatically by the ORM on every change to a row, a change to a transaction's postings included (`Versioned` in `models/ledger.py`), so no write path can forget it.

## Accounts

- `GET /accounts`
- `POST /accounts`
- `GET /accounts/{account}`
- `PATCH /accounts/{account}`
- `GET /accounts/{account}:pad?date=YYYY-MM-DD`

Accounts expose stable resource names such as `accounts/...` plus mutable `account_name` values.

`PATCH /accounts/{account}` writes the masked fields (see [Updates](#updates-patch)); effective-date validation runs against the resulting start and end dates.

`GET /accounts/{account}:pad` is a read-only computation endpoint. It returns the postings a synthetic pad transaction would need for the first upcoming balance assertion per currency after the requested date.

## Commodities

- `GET /commodities`
- `POST /commodities`
- `GET /commodities/{commodity}`
- `PATCH /commodities/{commodity}`
- `DELETE /commodities/{commodity}`

## Transactions

- `GET /transactions`
- `POST /transactions`
- `GET /transactions/{transaction}`
- `PATCH /transactions/{transaction}`
- `DELETE /transactions/{transaction}`
- `POST /transactions:merge`
- `POST /transactions/{transaction}:split`
- `POST /transactions/{transaction}:unsplit`

`GET /transactions` takes an AIP-160 `filter` and an AIP-132 `order_by`
(see [ADR 0013](../adr/0013-list-filtering-and-etags.md)). The filter is a
documented subset of AIP-160: terms joined with `AND` (no `OR`, `NOT` or
implicit AND), values quoted (`"…"`, with `\"` escapes) or bare.

| Term | Meaning |
|---|---|
| `transaction_date >= "2026-01-01"` | date comparison; `= != < <= > >=`, inclusive as written |
| `postings.account:"accounts/acc_x"` | some posting is in that account |
| `postings.account_name:"Assets:Bank"` | some posting is in that account or a `:`-descendant |
| `postings.units.symbol:"USD"` | some posting's units are in that commodity |
| `postings:(account_name:"Assets:Broker" AND units.symbol = "USD")` | one posting satisfies every condition (inside, `account_name = "…"` is an exact match) |
| `has_unassigned_postings()` | some posting has no account |
| `in_last_import()` | the transaction came from the most recent import batch |

Separate `postings.…` terms are independent ("some posting … and some
posting …"); use `postings:(…)` when one posting must match several
conditions, e.g. a broker account's USD leg. Any other field, operator or
function is rejected with `400 INVALID_FILTER`.

`order_by` is `transaction_date` (default, oldest first) or
`transaction_date desc`; ties are broken by resource name. Anything else is
`400 INVALID_ORDER_BY`. `convert` (a currency) still values each posting's
weight in that currency (`converted_weights`).

`PATCH /transactions/{transaction}?validate_only=true` (AIP-163) previews an edit: it runs every check and computation of the update, the etag check and balance filling included, and returns the transaction as it would be stored, then rolls back. Nothing is written; the returned `etag` and `update_time` are the stored ones, so a save may send the etag back.

`POST /transactions?validate_only=true` previews a create the same way: every check of the create (source ids included) and balance filling, then a rollback. It answers `200` (not `201`) with the transaction as it would be created.

`PATCH /transactions/{transaction}` writes only the masked fields (see [Updates](#updates-patch)). Source-id uniqueness is checked only when `import_metadata` is in the mask.

A posting's `account` is optional; `null` represents money not yet assigned to any account. Whenever a transaction's postings are (re)written by any of the routes below, the server appends one additional `account: null` posting per currency if the given postings don't already sum to zero within tolerance — a transaction's stored postings are therefore always fully balanced. There is no separate `issues`/imbalance field on a transaction response; any structural gap is represented directly as an `account: null` posting. See [domain-model.md](domain-model.md) and ADR 0012.

Transactions carry an `etag` like every resource (see [Versions](#versions-etags)); `:split` and `:unsplit` require it.

`POST /transactions/{transaction}:split` splits part of a posting's amount off into a new, unassigned posting, leaving the target's own account, cost, and price unchanged. Body: `posting_index` (0-based), `split_off_amount` (required — the remainder is always unassigned; there is no mode to redirect the split amount to an existing account or to set a posting's amount directly), `etag`. A cost- or price-bearing posting can be split; its rate is copied verbatim onto the new remainder posting.

`POST /transactions/{transaction}:unsplit` removes `posting_index`, merging its amount into an auto-detected destination: the first other posting in the transaction that matches `posting_index`'s symbol, cost, price, **and weight sign**. The match can itself be an unassigned posting. If no such posting exists, an unassigned `posting_index` is simply removed (which, since storage is always balance-filled, immediately reopens and re-fills the same gap — a no-op on the resulting postings, though the `etag` still changes); an accounted `posting_index` is rejected with `400 MERGE_TARGET_NOT_FOUND` rather than having its amount silently discarded. Merging never touches `narration` — the surviving posting's own narration is left exactly as it was, and no promotion to the transaction-level `narration` happens. Body: `posting_index`, `etag`.

`POST /transactions:merge` replaces two transactions with one, in a single commit: the merged transaction combines their postings, deduplicating postings that already match on account/amount/symbol/cost/price, takes the primary's date, prefers the primary's `payee`/`narration` when set, and holds both's import ids; the two originals are deleted. Body: `primary_transaction`, `secondary_transaction`, and optionally `primary_etag`, `secondary_etag`. Merging a transaction with itself is rejected with `400 INVALID_MERGE`.

## Prices

- `GET /prices`
- `POST /prices`
- `GET /prices/{price}`
- `PATCH /prices/{price}`
- `DELETE /prices/{price}`

`GET /prices` takes an AIP-160 `filter` and an AIP-132 `order_by`, with the
same grammar as `GET /transactions`: `price_date` (`= != < <= > >=`,
`YYYY-MM-DD`) and `base_symbol = VTI`, joined with `AND`. `order_by` is
`price_date` (default, oldest first) or `price_date desc`; ties are broken by
resource name. Anything else is `400 INVALID_FILTER` or `400 INVALID_ORDER_BY`.

## Balance Assertions

- `GET /balanceAssertions`
- `POST /balanceAssertions`
- `GET /balanceAssertions/{balance_assertion}`
- `PATCH /balanceAssertions/{balance_assertion}`
- `DELETE /balanceAssertions/{balance_assertion}`

## Attachments

- `GET /attachments`
- `POST /attachments`
- `GET /attachments/{attachment}`
- `PATCH /attachments/{attachment}`
- `DELETE /attachments/{attachment}`
- `POST /attachments/{attachment}:upload`

Attachments are canonical ledger records that reference documents stored by an external backend.

`POST /attachments` accepts `application/json` and returns `201 Created`. It creates the metadata record only — no file is transferred. Supply `document_url` to link a pre-existing document directly (`stored` status), or omit it to create a record in `pending_upload` status awaiting a subsequent `:upload` call. Returns `409 ALREADY_EXISTS` on duplicate `(account, original_filename, attachment_date)`.

`POST /attachments/{attachment}:upload` accepts `multipart/form-data` with a `file` field (and optional `title`). It uploads the file to the configured document backend and returns `202 Accepted`. Allowed from any attachment status; always resets to `pending_storage`.

The public attachment resource exposes these fields:

- `name`
- `account`
- `attachment_date`
- `original_filename`
- `media_type`
- `status`
- `document_url`
- `entity_metadata`
- `storage_metadata` — read-only informational object from the storage backend (see [attachment-storage.md](attachment-storage.md) for the field schema)

Attachment status values:

- `pending_upload`: record created, no file uploaded yet
- `pending_storage`: file accepted by the external backend, ingestion in progress
- `stored`: ingestion complete, `document_url` is available
- `failed`: external backend reported terminal failure
- `timed_out`: ingestion did not complete before the deadline

See [attachment-storage.md](attachment-storage.md) for the full status lifecycle and storage backend details.

## Diagnostics

- `POST /ledger:doctor`

Doctor returns derived issues, not canonical stored records. Current issue families include:

- `unbalanced_transaction`: posting amounts do not sum to zero within tolerance
- `account_not_effective`: a posting references an account whose effective date range does not cover the transaction date
- `unknown_commodity`: a posting references a symbol not present in the commodities table
- `lot_match_missing`: FIFO lot replay fails to find enough lots for a cost-tracked reduction
- `balance_assertion_failed`: running balance does not match a stored balance assertion within tolerance
- `attachment_pending_upload`: attachment record created but no file uploaded yet
- `attachment_storage_failed`: external backend reported terminal failure
- `attachment_storage_timed_out`: ingestion did not complete before the deadline

Each issue has the following fields:

| Field | Type | Description |
|---|---|---|
| `target` | string or null | Resource name of the affected entity |
| `code` | string | Machine-readable issue code (values above) |
| `severity` | string | Currently always `"error"` |
| `message` | string | Human-readable description |
| `details` | object | Code-specific key-value pairs (amounts, symbols, accounts) |
| `target_summary` | object | Snapshot of the target's key fields for display without a second API call |

## Reporting

- `POST /ledger:query`

Read-only reporting endpoint accepting a subset of the Beancount Query
Language. Full request/response contract, cell encoding, worked examples,
and error codes: [reporting-query.md](reporting-query.md). Decision record:
ADR 0011.

## Importers

- `GET /importers` (one page: `next_page_token` is always `""`)
- `GET /importers/{importer}`
- `PATCH /importers/{importer}`
- `POST /importers/{importer}:import`

Importer resource names use the installed plugin name, for example `importers/beancount`.

`PATCH /importers/{importer}` stores sparse persistent config for that importer (body `{"config": {...}}`).

`GET /importers` response includes a `file_descriptors` array per importer. Each descriptor has `name`, `label`, `description`, `accept`, and `required` fields. Importers that need more than one file declare multiple descriptors.

`POST /importers/{importer}:import` accepts multipart form data. Any number of named file fields may be uploaded; the names correspond to the importer's `file_descriptors`. A `config_override` field may optionally carry a JSON object string.

- `<file_descriptor_name>`: one or more named file uploads declared by the importer's `file_descriptors`
- `config_override`: optional JSON object encoded as a string

The service merges stored config with the one-off override, validates the merged result against the importer schema, and executes the import synchronously.

## Out Of Scope For This Spec

The current backend does not expose:

- an HTTP Beancount export endpoint (export is CLI-only via `export-beancount`)
