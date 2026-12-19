import { http, HttpResponse } from "msw";
import type { components } from "../../lib/api-schema";
import { ledger } from "./ledger";

export const TEST_TOKEN = "test-token";

type Schemas = components["schemas"];
type Posting = Schemas["PostingPayload"];

const unauthenticated = () =>
  HttpResponse.json(
    {
      detail: {
        code: "unauthenticated",
        message: "Missing or invalid API token",
      },
    },
    { status: 401 },
  );

const isAuthorized = (request: Request) =>
  request.headers.get("Authorization") === `Bearer ${TEST_TOKEN}`;

/** Mirrors the backend's page_size/page_token paging (default 50, max 100). */
function page<T>(items: T[], params: URLSearchParams) {
  const size = Math.min(Number(params.get("page_size") ?? 50), 100);
  const start = Number(params.get("page_token") ?? 0);
  const end = start + size;
  return {
    items: items.slice(start, end),
    next_page_token: end < items.length ? String(end) : null,
  };
}

/** Same-posting match of the backend's posting-level filters. */
function postingMatches(posting: Posting, params: URLSearchParams): boolean {
  const accountName = params.get("account_name");
  const currency = params.get("currency");
  const name = posting.account_name ?? "";
  if (
    accountName &&
    name !== accountName &&
    !name.startsWith(`${accountName}:`)
  ) {
    return false;
  }
  return !currency || posting.units.symbol === currency;
}

export const handlers = [
  http.get("/api/accounts", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const { items, next_page_token } = page(
      ledger.accounts,
      new URL(request.url).searchParams,
    );
    return HttpResponse.json<Schemas["ListAccountsResponse"]>({
      accounts: items,
      next_page_token,
    });
  }),

  http.get("/api/transactions", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const params = new URL(request.url).searchParams;
    const from = params.get("from_date");
    const to = params.get("to_date");
    const filtered = ledger.transactions
      .filter(
        (t) =>
          (!from || t.transaction_date >= from) &&
          (!to || t.transaction_date <= to) &&
          t.postings.some((p) => postingMatches(p, params)),
      )
      .sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
    if (params.get("order") === "desc") filtered.reverse();
    const { items, next_page_token } = page(filtered, params);
    return HttpResponse.json<Schemas["ListTransactionsResponse"]>({
      transactions: items,
      next_page_token,
    });
  }),
];
