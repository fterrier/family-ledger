import { http, HttpResponse } from "msw";
import type { components } from "../../lib/api-schema";
import { transactionFilter } from "./filter";
import { ledger } from "./ledger";

export const TEST_TOKEN = "test-token";

type Schemas = components["schemas"];
type Posting = Schemas["PostingPayload"];
type Transaction = Schemas["TransactionResource"];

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
const invalidArgument = (code: string, message: string) =>
  HttpResponse.json({ detail: { code, message } }, { status: 400 });

const notFound = () =>
  HttpResponse.json(
    { detail: { code: "not_found", message: "Not found" } },
    { status: 404 },
  );

/** Stores input postings and, like the server, appends one unassigned posting
 * per currency whose postings do not sum to zero. */
function storePostings(input: Schemas["PostingNormalizePayload"][]): Posting[] {
  const postings: Posting[] = input.map((p) => {
    const units = {
      amount: String(p.units?.amount),
      symbol: p.units?.symbol ?? "CHF",
    };
    return {
      ...p,
      account: p.account ?? null,
      account_name:
        ledger.accounts.find((a) => a.name === p.account)?.account_name ?? null,
      units,
      weight: units,
    } as Posting;
  });
  const sums = new Map<string, number>();
  for (const { units } of postings) {
    sums.set(
      units.symbol,
      (sums.get(units.symbol) ?? 0) + Number(units.amount),
    );
  }
  for (const [symbol, sum] of sums) {
    if (Math.abs(sum) > 1e-9) {
      const units = { amount: String(Number((-sum).toFixed(8))), symbol };
      postings.push({
        account: null,
        account_name: null,
        units,
        weight: units,
      });
    }
  }
  return postings;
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
    const orderBy = params.get("order_by");
    if (orderBy && !/^transaction_date( desc)?$/.test(orderBy)) {
      return invalidArgument("invalid_order_by", orderBy);
    }
    let matches;
    try {
      matches = transactionFilter(params.get("filter"));
    } catch (error) {
      return invalidArgument("invalid_filter", String(error));
    }
    const filtered = ledger.transactions
      .filter(matches)
      .sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
    if (orderBy === "transaction_date desc") filtered.reverse();
    const { items, next_page_token } = page(filtered, params);
    return HttpResponse.json<Schemas["ListTransactionsResponse"]>({
      transactions: items,
      next_page_token,
    });
  }),

  http.get("/api/transactions/:id", ({ request, params }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const stored = ledger.transactions.find(
      (t) => t.name === `transactions/${String(params.id)}`,
    );
    return stored ? HttpResponse.json<Transaction>(stored) : notFound();
  }),

  http.patch("/api/transactions/:id", async ({ request, params }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const index = ledger.transactions.findIndex(
      (t) => t.name === `transactions/${String(params.id)}`,
    );
    const stored = ledger.transactions[index];
    if (!stored) return notFound();
    const body = (await request.json()) as Schemas["UpdateTransactionRequest"];
    const { etag } = body.transaction;
    if (etag && etag !== stored.etag) {
      return HttpResponse.json(
        {
          detail: {
            code: "transaction_version_mismatch",
            message: `Transaction was modified since etag ${etag}; current etag is ${stored.etag}.`,
          },
        },
        { status: 409 },
      );
    }
    const next: Transaction = {
      ...stored,
      etag: `"${String(Number(stored.etag.replaceAll('"', "")) + 1)}"`,
    };
    for (const field of body.update_mask.split(",")) {
      if (field === "postings") {
        next.postings = storePostings(body.transaction.postings);
      } else if (field !== "etag") {
        Object.assign(next, {
          [field]: body.transaction[field as keyof typeof body.transaction],
        });
      }
    }
    ledger.transactions[index] = next;
    return HttpResponse.json<Transaction>(next);
  }),

  http.get("/api/balanceAssertions", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const { items, next_page_token } = page(
      ledger.balanceAssertions,
      new URL(request.url).searchParams,
    );
    return HttpResponse.json<Schemas["ListBalanceAssertionsResponse"]>({
      balance_assertions: items,
      next_page_token,
    });
  }),

  // A regex: in a path string, ":doctor" would be read as a parameter.
  http.post(/\/api\/ledger:doctor$/, ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    return HttpResponse.json<Schemas["DoctorLedgerResponse"]>({
      issues: ledger.issues,
    });
  }),
];
