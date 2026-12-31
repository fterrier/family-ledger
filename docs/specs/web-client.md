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
| Grid of the loaded transactions | every loaded line in the DOM, so the browser's find (Cmd-F) finds it; no virtualization until the browser cannot cope | integration test asserts every loaded line is rendered |
| Cold open of the transactions view (Tailscale / LAN) | < 1 s to first rows | E2E check |

How:

- **Optimistic writes.** Inline edits, bulk recategorizations and deletes show
  at once (over the list, `lib/kept`) and roll back with a toast on error; a
  later edit still on its way keeps showing while an earlier save comes back.
- **A save refreshes only its entry.** No list loads again after a write: the
  entry the server returned replaces it (a collection loaded whole, such as
  accounts, is updated in place for every page). Only the doctor's issues
  reload. A change made elsewhere (an etag conflict) reloads that entry's
  list.
- **Memoized rows.** Allocation rows are derived once per fetched page and
  memoized, not on every render. Every loaded line is drawn (no
  virtualization), so the browser's find works on them.
- **Aggressive caching.** Accounts and commodities rarely change, so they are
  cached for the session (`staleTime: Infinity`) and updated in place by writes
  to them. The next page loads once the end of the list comes near its view.
- **Doctor off the critical path.** `POST /ledger:doctor` runs in the background
  and is debounced after writes. It never blocks an edit.
- **Route-level code splitting** for the editor panel and import, so the first
  paint ships only the grid.
- **Bulk edits are optimistic**: every selected transaction shows its change at
  once; the saves go through the same one-at-a-time queue as inline edits.

### 2. Small

As little code as the job needs. Every line is a liability, and the Sheets
client's size is a cautionary example.

- **Generate, don't write.** API types and the typed fetch client come from the
  backend's OpenAPI schema (`openapi-typescript` + `openapi-fetch`). The app
  contains no hand-written request/response types.
- **Few, small dependencies.** A dependency is added only if it removes more
  code than it brings. That allows TanStack Query, React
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
| Grid | hand-rolled CSS grid rows (no table library: the allocation-row model is custom and needs no sorting or column machinery) |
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
    features/     # transactions/ (the ledger), accounts/, commodities/, prices/, import/, settings/; each imports only shared code
    components/   # shared UI: page, list, filters, money, picker, edit dialog and its lines
    lib/          # api client, the shared resources (ledger.ts), formatting, fuzzy matching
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
  with `etag` and `409 ETAG_MISMATCH`, and the AIP-160 `filter`
  subset the client sends.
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
  import and land on the last-import view; resolve a doctor issue from the
  issues panel.

## Deployment

The app is a static bundle served **same-origin** with the API, so no CORS
configuration is needed on the backend.

- production: an nginx container (port 8080) serves the built bundle at `/` and
  reverse-proxies `/api/` to `api:8000` (`FAMILY_LEDGER_API_UPSTREAM`); added as the
  optional compose override `docker/compose/docker-compose.web.yml` (same pattern as
  the Fava override). Deep links fall back to `index.html`; hashed assets are cached
  forever, `index.html` is always revalidated; a strict CSP (`default-src 'self'`)
  and `nosniff` are set on every response
- image: `ghcr.io/fterrier/family-ledger-web` (amd64 + arm64), built and published by
  CI on `main` after the end-to-end tests pass against the real stack
- development: the Vite dev server proxies `/api` to a local API
  (`http://localhost:8000`), so the browser also sees a single origin

## Journal Display Model

The transactions grid is a **journal**, like Fava or the Beancount file itself,
not the Sheets client's source/destination rows:

- each transaction is a header line (date, payee, narration, doctor issues)
  followed by one line per posting, in stored order
- a line's summary (`Summary` in `components/list`, the same for every
  line with one: a transaction's header, a balance, an attachment) holds its
  texts from the left (a main one: the payee, the account; a secondary
  one: the narration, the file name) and its problem (the doctor's
  issues) right-aligned at its end, with ⚠. A header's summary spans the
  amount and details columns, up to the actions. When room runs out the
  secondary text is cut first, then the problem down to its ⚠ (the message
  is its tooltip), the main text last; its texts share one baseline
- an absent payee or narration is offered as **Add payee** / **Add
  narration**, row buttons like **Edit** (shown on hover), which keep their
  room; their text starts where the payee's or narration's would
- a posting line shows the posting as stored: account, units, and cost `{…}` /
  price `@ …`; no converted weights
- an `account: null` posting is shown as **Unassigned**
- **balance assertions** are lines of their own, placed by date. An assertion
  checks the start of its day, so it follows the transactions of its own date.
  A failed assertion shows the doctor's actual amount and difference. The API
  cannot filter balance assertions yet, so the client applies the grid's filters
  to them.

### Where the logic lives

The browser does no ledger logic. It only maps the user's input onto API
requests and displays the responses. Light sanity checks (amount syntax, an
account name that exists) are allowed; anything else, such as balancing or
whether an account is open, is left to the server and shown through its errors
or doctor issues.

### Editing

All edits are optimistic `PATCH /transactions/{transaction}` calls with an
`update_mask` for the edited field:

Inline edits never change an amount, as in the Sheets client; anything that
does (amounts, dates, adding or removing postings, balance assertions,
attachments) goes through an edit dialog, so a quick edit cannot unbalance a
transaction. Inline:

- payee and narration on the header line (`update_mask=payee` / `narration`)
- the account and the narration of a posting (`update_mask=postings`); an
  unassigned posting has no narration (the server re-fills it)
- **split** a posting: the size typed is carved off it, signed like it, into a
  new unassigned posting (`POST /transactions/{t}:split`); the browser only
  checks it is a number, as the Sheets client does; **unsplit** merges a
  posting back into a matching one (`:unsplit`, the server picks it)
- unassigned postings are left out of the request; the server re-fills whatever
  remainder is still unassigned
- the doctor runs in the background and is refreshed after every save
- only `Enter` or `Tab` saves an edit; `Esc` and clicking elsewhere cancel it, so a
  stray keypress can never write to the ledger
- the last save can be undone (the toast's **Undo**): the
  previous values are written back with the saved version's etag, so a change made
  elsewhere since is reported (409), not overwritten
- amounts are decimal strings end to end: never parsed to floating-point numbers,
  never computed in the browser (display formats the string exactly)

### Edit dialog

One dialog for every kind of entry (`components/edit-dialog.tsx`, like the Sheets
client's edit sidebar): each entity names itself (the title, Create/Save and
Delete labels follow) and declares only its fields; the entry dialogs share
their props, account field and account check (`entry-fields.tsx`), and the
journal's balance and attachment lines one layout (`EntryLine`). Each entity declares its fields (a typed input, or
its own editor) and where they go, so every entry reads alike: **title** fields
head the entry (the first in semibold, the next quieter), a **corner** chip (the
date) sits by the dialog's title, and the **body** takes the rest. Inputs show
no box until hovered or edited; all text shares one left edge; the dialog opens
in the leading field, whose suggestions wait for typing. The dialog keeps the values, saves with **Save**
or `⌘/Ctrl+Enter` (a plain `Enter` never saves), shows what the server refused
and stays open, asks before discarding changes (`Esc`, Cancel), and deletes
after a confirmation.

- **transaction** (the line's **Edit** button): date, payee,
  narration and the postings table (account, amount and currency, cost, price,
  each in its own column on every line; add and remove postings); saved in one `PATCH` with
  `update_mask=transaction_date,payee,narration,postings`, undoable like an
  inline edit
- **new entry** (the **New** button, dated today; or the **+ New** line that
  appears when hovering the boundary above a transaction, dated like it): a new
  transaction, created with
  `POST /transactions` (undo deletes it). A switch by the dialog's title
  (Transaction · Balance · Attachment) makes it another kind on the same date,
  asking first if anything was typed
- **balance** (its line's **Edit**): the account as the title, the date
  in the corner, the amount and its currency (the balance at the start of the
  day); saved with `POST /balanceAssertions` or a `PATCH` with
  `update_mask=account,assertion_date,amount`; a stored one shows the doctor's
  finding, worded as on its journal line ("Actual 1,200.00 CHF, off by -34.50"),
  or "Matches the ledger"
- **attachment** (its line's **Edit**): the account as the title, the
  date in the corner, and a box to drop or choose the file; a new one is
  created (`POST /attachments`, in `pending_upload`) and its file sent with
  `POST /attachments/{id}:upload` (multipart; nginx accepts up to 50 MB). An
  upload that fails after the create is retried on the same attachment, never
  creating a second; on a stored one a new file replaces it, and **Open ↗**
  links the stored document
- balances and attachments have no `validate_only` on the server: they are
  checked when saved, and the browser only checks that the account exists and
  the amount looks like a number
- transaction: the payee is the title (suggesting payees used before), the
  narration under it, the date in the corner; the postings are laid out like
  journal lines, amounts formatted except while edited; an empty line is
  always ready after the last one (no "add" button), `Enter` moves account →
  amount → next line; Remove shows on the line hovered. An empty field says
  what goes in it with a placeholder (Amount, Cost, Price, as a balance's
  Amount); every placeholder in the app has one faint look. An amount and its
  currency are one field (`MoneyField`), the same in a posting and a balance;
  the remainder's text is laid out like it (`MoneyText`). Every text on a line,
  field or not, is placed by the same numbers (one size, a 32px box, a 20px
  line), so all share one baseline; a test holds every kind of line to it
- a posting line left without an amount takes the rest: the server fills it in
  and the preview's amount shows faintly in it; a line with neither account nor
  amount is left out
- the server's remainder is the last line ("Unassigned", in amber); **Assign**
  puts it in the empty line and moves to its account
- a payee picked on an entry without accounts offers the accounts its last
  transaction used (**Use these accounts**): an explicit choice, never applied
  on its own
- the remainder under the postings is the server's: a `validate_only` `PATCH`
  (without the etag) or `POST` previews the draft a moment after each change
  and shows its unassigned postings, or what it refuses; the browser only
  checks that an account exists and amounts look like numbers

## MVP Scope (Phase 1: replace Sheets editing)

### 1. Settings

- API token entry, Test connection, clear token
- default currency of new entries (as in the mobile app), one of the ledger's
  commodities, stored in this browser: a new transaction's lines, a new
  balance and the empty line of an edited transaction start in it; not set,
  their currency starts empty (nothing is guessed)
- price decimals (0 to 8, 2 until chosen), stored in this browser: the prices
  list rounds each price to them for display; the price dialog shows every
  digit
- local preferences (shortlisted accounts and symbols, default source account and
  default symbol for Add Transaction), kept in `localStorage`, mirroring Sheets'
  Sheet Settings

### 2. Transactions grid

- **filter bar**, kept in the URL and mapped onto the `GET /transactions`
  `filter`: date range (year pills + custom range), account subtree (with the
  account picker, whose first option **Unassigned** picks transactions with
  unassigned postings), currency, last import; plus a client-side text search
  over payee/narration among loaded rows
- **issues filter**, showing the number of entries the doctor flagged: only
  those (`issues=1`), combinable with the other filters. It sits in the title
  line, which keeps its height (as does the note on edited entries): nothing
  below moves as they come and go
- **paged loading**: pages fetched with `page_token`, the next one once the
  list is scrolled within 200px of its end (`useLoadMore`, as for prices: the
  list's own scroll events, checked again after each page); every loaded
  line drawn. A list never loads again on its own (window focus, back
  online). Refresh loads a list afresh (its cached pages are from
  before the writes)
- **journal lines** with inline, optimistic editing (see
  [Journal Display Model](#journal-display-model))
- **account picker** (posting accounts, the account filter): each
  typed word matches in order, as a substring or letter by letter ("food groc" →
  `Expenses:Food:Groceries`), with the matched letters marked; whole path segments,
  letters starting consecutive segments match too ("exfo" →
  `Expenses:Food`). The list is alphabetical (accounts in the server's
  order, payees sorted) and typing only filters it, never reorders it.
  Typing only suggests: `↓`/`↑` or a click put a
  suggestion in the box, and `Enter`/`Tab` save exactly what is in the box (a name
  that is not an account is refused), so nothing is ever picked for the user;
  accounts closed on the transaction date are listed greyed out, not pickable.
  An account clicked before the account list is in opens once it is
- (done) **written entries stay** (every list; `lib/kept`): every write
  (inline, a dialog, split, merge, delete, a balance, an attachment, a
  price, an account, a commodity) goes through `useWritten`, which lays the
  entry over its lists as the server returned it (a deleted one goes); no
  list loads again. Every entry edited stays where it was, its date changed
  or not, the filters matching it or not (the browser does not check them),
  even when its list loads again; its date in italics ("Edited since the
  list loaded"). The title line says how many ("N entries edited"), with
  **Refresh** to load the list again as saved, as does any filter change or
  opening the page again. A new entry shows, marked, where its date puts it
  among the loaded ones, on top if older than all of them
- **posting actions**: split and unsplit; delete a transaction (with
  confirmation)
- **lists** (the journal, accounts and the pages to come) work one way, with
  the mouse: a row is highlighted while hovered and shows its actions (Edit,
  Split, …) at its end; a click on a payee, narration or account edits it in
  place. There is no keyboard navigation for now: when it comes, it comes to
  every list at once
- **show** transactions, balance assertions, attachments or any combination, in
  the URL as `show=`; hidden transactions are not loaded, and at least one kind
  stays shown
- **attachments** are journal lines too, placed by date after the balance
  assertions of it: the account, the file name, a status badge until the
  document is stored (not uploaded, storing, failed, timed out) and a link that
  opens it; like balance assertions they are read-only here, follow the date and
  account filters in the browser, and are hidden by the Unassigned and currency
  filters
- **multi-select bulk actions**: set the account of unassigned postings, merge,
  delete. Transactions are selected with a checkbox on their header line
  (Shift-click for a range), or all loaded ones with the checkbox in the
  header; a bar floating at the
  bottom (so the rows never move) shows the count and the actions, and a filter
  change clears the selection. **Assign account** fills the one unassigned
  posting of each selected transaction; one with several is skipped and named,
  for the user to finish. **Merge** (exactly two selected) asks which one's date
  and payee to keep and calls `POST /transactions:merge` with both etags.
  Skipped and failed transactions stay selected. Applied as
  per-transaction API calls, optimistically, with a failure summary naming each
  transaction (no bulk endpoint needed). **Delete** asks first and sends each transaction's etag, so one changed elsewhere is kept and
  reported
- **doctor issues inline**: at the end of the summary of the entry they are
  about (a transaction's header, a balance, an attachment), highlighted

### 3. Beancount editor (postponed)

Edit a whole transaction as Beancount text, with all parsing and formatting on
the server, following AIP conventions:

- `GET /transactions/{transaction}?view=BEANCOUNT` fills an output-only
  `beancount` field, formatted like the `export-beancount` CLI
- `PATCH /transactions/{transaction}` (and `POST /transactions` for new ones,
  which would need `validate_only` added) accepts `beancount` text as an
  alternative to the structured fields; with `validate_only=true` it returns
  the parsed transaction or errors with line numbers, without saving
- saving sends the same request without `validate_only`
- the formatter and the Beancount parser move into a shared core service used by
  the export CLI, the importer and the API

### 4. Issues panel

- `POST /ledger:doctor` results grouped by code, shown with `target_summary`
- an overview of all issues, including ones outside the loaded journal; clicking
  one shows its transaction or balance assertion in the journal
- refreshed in the background, debounced after writes; never blocks editing

### 5. Import

- (done) the importers (`GET /importers`), one row each with the files it
  takes; **Import…** opens a dialog with one file field per declared file
  (one file each), and the options the importer's schema requires (the
  prices' date), sent as the run's `config_override`; it runs
  `POST /importers/{importer}:import` and shows, per kind of entry, what was
  created, skipped as a duplicate and not imported (with examples), then the
  warnings
- (done) **Settings**: the importer's schema as dialog lines: a text or a
  date, a choice (`enum`), a checkbox (`boolean`), an account picker
  (`x-resource-type: account`), a mapping a line per entry plus a blank
  line to add one (`additionalProperties`); each with its description
  - the Import dialog shows them at their current values (stored, else the
    default); what is changed there is sent as `config_override`, for that
    run only
  - **Edit** next to **Import** (the primary action) shows the stored
    settings only and stores, with `PATCH /importers/{plugin}` (mask
    `config`), every one set, as the Sheets client does: an empty one (a
    checkbox: "Use default") is left to its default; an account must exist
  - when importing, an emptied setting is not sent
- (done) **Show in the ledger** opens it on **Last import** (`last_import=1`,
  `in_last_import()`), a filter of the ledger's filter bar; it hides balances
  and attachments (only transactions record their import), and the issues
  view, filtered in the browser, cannot apply it

## Later Phases (not in MVP)

- **Phase 2, other entities**: pages for commodities and prices (CRUD),
  importer settings (`PATCH /importers/{importer}`), and a balances view.
  Balances and attachments are edited in the journal.
- **Accounts page** (done): the accounts as a tree, each under its parent
  (a parent that is no account, such as `Expenses` over `Expenses:Food`, is a
  plain row), with the dates each is open between. **New** and a row's
  **Edit** open the entry dialog: its name, "Opens on" and "Closes on". Accounts
  are closed, never deleted (the API has no delete). A save replaces the
  account in place, and reloads the doctor's issues; a rename also reloads
  the transactions, which show account names.
- **Commodities page** (done): one row per commodity, its symbol and
  ticker; **New** and a row's **Edit** open the entry dialog (symbol as the
  title, the ticker on a line), which also deletes after confirming. Accounts
  and commodities share one list (`components/list`: List, ListRow,
  RowButton).
- **Prices page** (done): the prices, newest first (`GET /prices` with
  `order_by=price_date desc`), 100 at a time, the next page loading as the
  list scrolls to its end; filtered on the server by commodity
  (`base_symbol`) and dates, with the ledger's date filter (year buttons,
  From, To: `components/filters`). **New** (today, in the default
  currency) and a row's **Edit** open the entry dialog: the commodity as
  the title, the date in the corner, the price of one unit on a line (every
  digit; the list shows the decimals chosen in the settings).
- **Phase 3, reporting**: net worth and cash-flow dashboards and per-account charts
  via `POST /ledger:query` (reusing the query shapes from the mobile client)
- **Sheets retirement**: once the web client covers daily use, decide whether to
  freeze or remove the Google Sheets client

## Non-Goals

- offline use
- multiple users or per-user permissions
- any backend change for the MVP (bulk endpoints, server-side text search and CORS
  are explicitly avoided; revisit only if performance requires it, and ask first)
