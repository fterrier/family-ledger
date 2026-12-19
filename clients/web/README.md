# family-ledger web client

Desktop web client for family-ledger. Spec: [docs/specs/web-client.md](../../docs/specs/web-client.md).

## Development

```bash
npm ci
npx playwright install chromium   # browser for the integration tests
npm run dev                       # http://localhost:5173, proxies /api to http://localhost:8000
```

Point the dev proxy at another API with `FAMILY_LEDGER_API_URL=http://host:8000 npm run dev`.
Enter the API token on the Settings page.

## Checks

```bash
npm test               # unit (Node) + integration (Vitest Browser Mode, Chromium) tests
npm run lint
npm run typecheck
npm run format:check
npm run build && npm run size   # bundle-size budget
```

## API types

`src/lib/api-schema.d.ts` is generated from the backend's OpenAPI schema. Regenerate it
after any backend API change (CI fails on drift):

```bash
npm run api:generate
```

## Tests

- `*.test.ts`: unit tests for pure logic, run in Node.
- `*.test.tsx`: integration tests, run in a real browser. Render with `renderApp()` from
  `src/testing/test-utils.tsx`, drive the UI through role/label locators, and assert with
  `expect.element(...)`. The API is served by MSW handlers (`src/testing/mocks/`) backed by
  an in-memory ledger; any request without a handler fails the test.
