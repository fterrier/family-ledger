# Web Client

## Purpose

The web client is a desktop-first browser app for day-to-day ledger management:
reviewing imported transactions, categorizing and splitting them, entering manual
transactions, resolving doctor issues, and running imports.

Its goal is to replace the Google Sheets client for desktop editing work. The
mobile client stays the quick-entry and on-the-go app.

The web client is a client of the API. It is not the source of truth. All writes
go through the API, and the MVP requires **no backend changes**.

## Principles

Two principles drive every design and review decision.

### 1. Swift

The app must feel instant. Budgets, enforced in CI where noted:

| Budget | Target | Enforced by |
|---|---|---|
| Initial JS bundle | ≤ 150 KB gzipped | `size-limit` check in CI |
| Inline edit, split, recategorize | UI updated in the same frame (optimistic), server confirmation in the background | integration tests assert the new value is visible before the mocked response resolves |
| Grid with 10,000 transactions | smooth scrolling; only visible rows in the DOM | integration test asserts the rendered row count stays bounded |
| Cold open of the transactions view (Tailscale / LAN) | < 1 s to first rows | E2E check |

How:

- **Optimistic writes.** Inline edits, splits, unsplits and bulk recategorizations
  update the TanStack Query cache immediately and roll back with a toast on error.
- **Virtualized grid.** Allocation rows are derived once per fetched page and
  memoized, not on every render.
- **Aggressive caching.** Accounts and commodities rarely change, so they are
  cached for the session (`staleTime: Infinity`) and invalidated only by writes
  to them. The next transaction page is prefetched before the user reaches it.
- **Doctor off the critical path.** `POST /ledger:doctor` runs in the background
  and is debounced after writes. It never blocks an edit.
- **Route-level code splitting** for the editor panel and import, so the first
  paint ships only the grid.
- **Bulk actions use bounded concurrency** (4 requests in flight), not strictly
  sequential calls.

### 2. Small

As little code as the job needs. Every line is a liability, and the Sheets
client's size is a cautionary example.

- **Generate, don't write.** API types and the typed fetch client come from the
  backend's OpenAPI schema (`openapi-typescript` + `openapi-fetch`). The app
  contains no hand-written request/response types.
- **Few, small dependencies.** A dependency is added only if it removes more
  code than it brings. That allows TanStack Query and TanStack Virtual, React
  Router and `openapi-fetch`. It rules out component libraries, state libraries
  (server state lives in TanStack Query, UI state in the URL or the component),
  date libraries (use `Intl` and plain `YYYY-MM-DD` strings), CSS-in-JS and
  form libraries.
- **Platform first.** Native `<dialog>`, `<form>`, `<input>` and `<select>`, with
  plain CSS (CSS modules). Custom widgets only where the platform falls short:
  the account combobox and the grid.
- **The server does the ledger logic.** Balancing, splitting, unsplitting and
  validation stay on the server. The client only derives display rows and
  builds request payloads.
- **No speculative abstraction.** Extract a helper on the second use, not the
  first. Each phase ships only the screens it lists.
- **Test code is code too.** The in-memory fake ledger implements only the
  server behavior the tests exercise.

## Users And Authentication

- single user (the ledger owner), reached over Tailscale on the NAS
- authenticates with the existing `FAMILY_LEDGER_API_TOKEN` bearer token
- the token is entered once on a Settings screen and kept in browser
  `localStorage`; a **Test connection** button calls `GET /accounts?page_size=1`
- because the token lives in `localStorage`, the app ships a strict
  Content-Security-Policy (no inline scripts, no third-party origins) to limit
  XSS exposure
- per-user accounts are out of scope (they would need backend auth changes)

## Stack

| Concern | Choice |
|---|---|
| Language / build | TypeScript (strict), Vite, React |
| Server state | TanStack Query (caching, invalidation, optimistic updates) |
| Grid | hand-rolled on TanStack Virtual (no table library: the allocation-row model is custom and needs no sorting or column machinery) |
| Routing | React Router; filter state lives in the URL query string so views are bookmarkable |
| API types / client | generated from the backend's OpenAPI schema with `openapi-typescript`; `openapi-fetch` client |
| UI | native elements + CSS modules; no component, state, form or date libraries (see [Principles](#principles)) |
| Tests | Vitest (Node for pure logic, Browser Mode + Playwright provider for components), MSW, Playwright for E2E (see [Testing](#testing)) |
| Lint / format / types | ESLint (`@vitest/eslint-plugin`, `eslint-plugin-playwright`), Prettier, `tsc --noEmit` |
| Location | `clients/web/` |
| CI | `.github/workflows/web.yml` (format check, lint, typecheck, API-type drift check, bundle-size budget, unit + integration tests, E2E), path-filtered like `mobile.yml` |

Development follows the repository's strict TDD order: failing test first,
then implementation.

### Project structure

The project layout follows the feature-based structure of
[bulletproof-react](https://github.com/alan2207/bulletproof-react) (`apps/react-vite`):

```
clients/web/
  src/
    app/          # router, routes, AppProvider (QueryClient, router, toasts)
    features/     # transactions/, issues/, import/, settings/ (each with api/, components/, model/)
    components/   # shared UI (combobox, dialog, toast, grid primitives)
    lib/          # api client, query client, url-state helpers
    testing/      # test-utils (renderApp), MSW handlers, in-memory fake ledger, data generators
  e2e/            # Playwright end-to-end tests
```

Tests are colocated with the code they cover (`*.test.ts(x)` beside the source).

## Testing

The strategy follows the integration-heavy "testing trophy" used by
bulletproof-react and the Epic Stack. Most confidence comes from integration
tests that render whole routes against a mocked API, a small set of E2E tests
covers the critical journeys, and unit tests cover pure domain logic. Tool
choices follow the current official docs: Vitest recommends Browser Mode with
the Playwright provider for component tests and MSW for API mocking.

| Layer | Runs in | Covers | Share |
|---|---|---|---|
| **Unit** | Vitest, Node environment | pure logic: weight grouping and allocation rows, posting-payload and `update_mask` builders, account fuzzy search, filter ↔ URL params | many, fast |
| **Integration** | Vitest Browser Mode (Playwright provider, Chromium) with `vitest-browser-react` | whole routes and features rendered with real providers, user-driven through `page` locators, API served by MSW | **the bulk** |
| **E2E** | `@playwright/test` against the real Docker stack (API + Postgres + nginx web container) | a few critical journeys end to end | few |
| **Contract** | CI | generated API types match the backend's current OpenAPI schema | one check |

### Rules

- **Test behavior, not implementation.** Query by role, label and text
  (`getByRole('button', { name: 'Split' })`); `data-testid` only as a last resort.
  No assertions on component state, hooks or props.
- **Integration tests use real browsers.** Use `render` from `vitest-browser-react`,
  `page` / `userEvent` from `vitest/browser`, and the auto-retrying
  `expect.element(...)`. Do not use `@testing-library/user-event` or jsdom for
  component tests.
- **Mock the network, not modules.** No `vi.mock` of the API client or fetch. MSW
  handlers (`msw/browser` worker in Browser Mode, `msw/node` for unit tests that
  need it) sit in front of a small typed in-memory fake ledger in `src/testing/`.
  Handlers are typed from the generated OpenAPI types so they cannot drift from
  the real API. `onUnhandledRequest: 'error'`; handlers and fake data reset after
  each test.
- **Fake ledger reproduces server rules that the UI depends on.** That means
  `update_mask` handling, `account: null` balance filling, `:split` and `:unsplit`
  with `update_time` and `409 transaction_version_mismatch`, and `last_import`.
  E2E tests confirm the real backend does the same.
- **One `renderApp(ui, { url })` helper** in `src/testing/test-utils.tsx` wraps the
  real `AppProvider` with a memory router at `url`, a fresh `QueryClient` per test
  (`retry: false`), and a seeded token. Tests never share a `QueryClient`.
- **E2E tests follow Playwright best practices.** They use role-based locators and
  web-first assertions (`await expect(locator).toBeVisible()`), and each test is
  isolated with its own data seeded through the API. Traces are recorded on
  first retry in CI.
- **Initial E2E journeys:** categorize an uncategorized imported transaction; split
  and then unsplit; bulk-recategorize several rows; add a transaction; run an
  import and land on the `last_import` view; resolve a doctor issue from the
  issues panel.

## Deployment

The app is a static bundle served **same-origin** with the API, so no CORS
configuration is needed on the backend.

- production: an nginx container serves the built bundle at `/` and reverse-proxies
  `/api/` to `api:8000`; added as an optional compose override
  `docker/compose/docker-compose.web.yml` (same pattern as the Fava override)
- image: `ghcr.io/fterrier/family-ledger-web`, built by CI on `main`
- development: the Vite dev server proxies `/api` to a local API
  (`http://localhost:8000`), so the browser also sees a single origin

## Transaction Display Model

The transactions grid uses the same **weight-based allocation-row model** as the
Sheets client (see [google-sheets-client.md](google-sheets-client.md#supported-transaction-model)),
so rows look the same as in the spreadsheet:

- weights come from the API's per-posting `weight` field; zero-weight postings are hidden
- postings are grouped by weight symbol; the first posting of each group is the source,
  the rest are destinations (one row per destination)
- rows of one transaction are visually banded together
- an `account: null` posting is an **unassigned** row (blank destination), shown highlighted
  as "uncategorized"
- transactions with any `cost`/`price` posting allow inline edits only for
  `payee`/`narration`; postings are edited in the transaction editor

Unlike the Sheets client, the web client never rebuilds postings locally for
splits. It delegates to the server:

- **split**: `POST /transactions/{transaction}:split` with `posting_index`,
  `split_off_amount`, `update_time`
- **unsplit**: `POST /transactions/{transaction}:unsplit` with `posting_index`, `update_time`
- **assign / change destination account** and **change amount**:
  `PATCH /transactions/{transaction}` with `update_mask=postings`, built from the
  last-read transaction; the server re-balances with `account: null` postings
- a `409 transaction_version_mismatch` refetches the transaction and shows a toast

## MVP Scope (Phase 1: replace Sheets editing)

### 1. Settings

- API token entry, Test connection, clear token
- local preferences (shortlisted accounts and symbols, default source account and
  default symbol for Add Transaction), kept in `localStorage`, mirroring Sheets'
  Sheet Settings

### 2. Transactions grid

- **filter bar** mapped 1:1 to `GET /transactions` params: date range (year pills +
  custom range), account subtree (`account_name`, with fuzzy hierarchical search),
  `currency`, `last_import`; plus a client-side text search over payee/narration
  among loaded rows
- **paged loading**: pages fetched with `page_token`, the next one prefetched before
  the user reaches it; rows virtualized
- **inline edit** (optimistic): payee, narration, destination account (combobox
  showing only accounts active on the transaction date), amount
- **row actions**: split, unsplit, open editor, delete (with confirmation)
- **keyboard**: arrow navigation, `Enter` to edit, `Esc` to cancel, `Tab` to the next
  cell, a shortcut to jump to the next uncategorized row
- **multi-select bulk actions**: set destination account, delete; applied as
  per-transaction API calls with bounded concurrency (4 in flight), applied
  optimistically, with a progress indicator and a per-row failure summary (no bulk
  endpoint needed)
- **issues column**: doctor issues for the row's transaction, with row highlighting

### 3. Transaction editor (side panel)

- date, payee, narration, tags
- full postings editor: account, units, cost, price, reorder, add/remove posting
- server validation errors from the save are shown inline on the offending field
- saves via `PATCH` with an `update_mask` covering only the changed fields
- delete transaction
- the same panel creates new transactions (**Add Transaction**), in simple
  (two-posting) and advanced (posting list) modes

### 4. Issues panel

- `POST /ledger:doctor` results grouped by code, shown with `target_summary`
- clicking an issue whose target is a transaction opens it in the editor
- refreshed in the background, debounced after writes; never blocks editing

### 5. Import

- choose importer (`GET /importers`), upload a file, optional one-off overrides,
  run `POST /importers/{importer}:import`
- show the result, then open the grid filtered to `last_import`

## Later Phases (not in MVP)

- **Phase 2, other entities**: pages for accounts, balance assertions, commodities,
  prices and attachments (CRUD), importer settings (`PATCH /importers/{importer}`),
  and a balances view
- **Phase 3, reporting**: net worth and cash-flow dashboards and per-account charts
  via `POST /ledger:query` (reusing the query shapes from the mobile client)
- **Sheets retirement**: once the web client covers daily use, decide whether to
  freeze or remove the Google Sheets client

## Non-Goals

- offline use
- multiple users or per-user permissions
- any backend change for the MVP (bulk endpoints, server-side text search and CORS
  are explicitly avoided; revisit only if performance requires it, and ask first)
