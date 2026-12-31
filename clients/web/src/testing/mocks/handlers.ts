import { http, HttpResponse } from "msw";
import type { components } from "../../lib/api-schema";
import { priceFilter, transactionFilter } from "./filter";
import { VERSION } from "../version";
import { ledger } from "./ledger";

export const TEST_TOKEN = "test-token";

type Schemas = components["schemas"];
type Posting = Schemas["PostingPayload"];
type Transaction = Schemas["TransactionResource"];

/** An AIP-193 error, as the backend sends it. */
export const apiError = (
  code: number,
  status: string,
  reason: string,
  message: string,
) =>
  HttpResponse.json(
    {
      error: {
        code,
        status,
        message,
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.ErrorInfo",
            reason,
            domain: "family-ledger",
            metadata: {},
          },
        ],
      },
    },
    { status: code },
  );

const unauthenticated = () =>
  apiError(
    401,
    "UNAUTHENTICATED",
    "UNAUTHENTICATED",
    "Missing or invalid API token",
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
    next_page_token: end < items.length ? String(end) : "",
  };
}

/** Same-posting match of the backend's posting-level filters. */
const invalidArgument = (reason: string, message: string) =>
  apiError(400, "INVALID_ARGUMENT", reason, message);

const notFound = () =>
  apiError(404, "NOT_FOUND", "TRANSACTION_NOT_FOUND", "Not found");

const etagMismatch = (sent: string, stored: { etag: string }) =>
  apiError(
    409,
    "ABORTED",
    "ETAG_MISMATCH",
    `Transaction was modified since etag ${sent}; current etag is ${stored.etag}.`,
  );

/** Stores input postings and, like the server, fills in the one posting
 * sent without an amount and appends one unassigned posting per currency
 * whose postings do not sum to zero. */
function storePostings(input: Schemas["PostingNormalizePayload"][]): Posting[] {
  const symbol = input.find((p) => p.units)?.units?.symbol ?? "CHF";
  const rest = -input.reduce((sum, p) => sum + Number(p.units?.amount ?? 0), 0);
  const postings: Posting[] = input.map((p) => {
    const units = p.units
      ? { amount: String(p.units.amount), symbol: p.units.symbol ?? "CHF" }
      : { amount: String(Number(rest.toFixed(8))), symbol };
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
    // The server lists accounts by name.
    const { items, next_page_token } = page(
      ledger.accounts.toSorted((a, b) =>
        a.account_name.localeCompare(b.account_name),
      ),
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

  http.post("/api/transactions", async ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const body = (await request.json()) as Schemas["TransactionNormalizeData"];
    const created: Transaction = {
      name: `transactions/txn-new-${String(ledger.transactions.length + 1)}`,
      etag: '"1"',
      update_time: "2026-01-01T00:00:00Z",
      transaction_date: body.transaction_date,
      payee: body.payee ?? null,
      narration: body.narration ?? null,
      tags: body.tags ?? [],
      postings: storePostings(body.postings),
    };
    // AIP-163: a preview creates nothing.
    if (new URL(request.url).searchParams.get("validate_only") === "true") {
      return HttpResponse.json<Transaction>(created);
    }
    ledger.transactions.push(created);
    return HttpResponse.json<Transaction>(created, { status: 201 });
  }),

  http.patch("/api/transactions/:id", async ({ request, params }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const index = ledger.transactions.findIndex(
      (t) => t.name === `transactions/${String(params.id)}`,
    );
    const stored = ledger.transactions[index];
    if (!stored) return notFound();
    const body = (await request.json()) as Schemas["TransactionUpdateData"];
    const { etag } = body;
    if (etag && etag !== stored.etag) return etagMismatch(etag, stored);
    const next: Transaction = {
      ...stored,
      etag: `"${String(Number(stored.etag.replaceAll('"', "")) + 1)}"`,
    };
    // AIP-134: an omitted mask is the fields sent.
    const mask =
      new URL(request.url).searchParams.get("update_mask") ??
      Object.keys(body).join(",");
    for (const field of mask.split(",")) {
      if (field === "postings") {
        next.postings = storePostings(body.postings ?? []);
      } else if (field !== "etag") {
        Object.assign(next, { [field]: body[field as keyof typeof body] });
      }
    }
    // AIP-163: a preview is not stored and reports the stored version.
    if (new URL(request.url).searchParams.get("validate_only") === "true") {
      return HttpResponse.json<Transaction>({ ...next, etag: stored.etag });
    }
    ledger.transactions[index] = next;
    return HttpResponse.json<Transaction>(next);
  }),

  http.delete("/api/transactions/:id", ({ request, params }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const stored = ledger.transactions.find(
      (t) => t.name === `transactions/${String(params.id)}`,
    );
    if (!stored) return notFound();
    const etag = new URL(request.url).searchParams.get("etag");
    if (etag && etag !== stored.etag) return etagMismatch(etag, stored);
    ledger.transactions = ledger.transactions.filter((t) => t !== stored);
    return new HttpResponse(null, { status: 204 });
  }),

  // Like the server: one new transaction with both's assigned postings
  // (duplicates once) and the primary's date and payee replaces the two.
  http.post(/\/api\/transactions:merge$/, async ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const body = (await request.json()) as Schemas["MergeTransactionRequest"];
    const find = (name: string) =>
      ledger.transactions.find((t) => t.name === name);
    const primary = find(body.primary_transaction);
    const secondary = find(body.secondary_transaction);
    if (!primary || !secondary) return notFound();
    for (const [stored, etag] of [
      [primary, body.primary_etag],
      [secondary, body.secondary_etag],
    ] as const) {
      if (etag && etag !== stored.etag) return etagMismatch(etag, stored);
    }
    const seen = new Set<string>();
    const postings = [...primary.postings, ...secondary.postings].filter(
      (p) => {
        const key = `${String(p.account)} ${p.units.amount} ${p.units.symbol}`;
        if (!p.account || seen.has(key)) return false;
        seen.add(key);
        return true;
      },
    );
    const merged: Transaction = {
      ...primary,
      name: `${primary.name}-merged`,
      payee: primary.payee ?? secondary.payee ?? null,
      narration: primary.narration ?? secondary.narration ?? null,
      postings: storePostings(postings),
    };
    ledger.transactions = [
      ...ledger.transactions.filter((t) => t !== primary && t !== secondary),
      merged,
    ];
    return HttpResponse.json<Transaction>(merged);
  }),

  // Like the server: :split carves split_off_amount off a posting into a new
  // unassigned one after it; :unsplit merges a posting into the first other
  // one with the same currency and sign.
  http.post(
    /\/api\/transactions\/[^/]+:(split|unsplit)$/,
    async ({ request }) => {
      if (!isAuthorized(request)) return unauthenticated();
      const [, id = "", method] =
        /\/transactions\/([^/]+):(split|unsplit)$/.exec(
          new URL(request.url).pathname,
        ) ?? [];
      const index = ledger.transactions.findIndex(
        (t) => t.name === `transactions/${id}`,
      );
      const stored = ledger.transactions[index];
      if (!stored) return notFound();
      const body = (await request.json()) as Schemas["SplitTransactionRequest"];
      if (body.etag !== stored.etag) return etagMismatch(body.etag, stored);
      const postings = [...stored.postings];
      const target = postings[body.posting_index];
      if (!target)
        return invalidArgument("posting_index_out_of_range", "Out of range");
      const amount = Number(target.units.amount);
      const money = (value: number) => {
        const units = {
          amount: String(Number(value.toFixed(8))),
          symbol: target.units.symbol,
        };
        return { units, weight: units };
      };
      if (method === "split") {
        const off = Number(body.split_off_amount);
        postings.splice(
          body.posting_index,
          1,
          { ...target, ...money(amount - off) },
          { account: null, account_name: null, ...money(off) },
        );
      } else {
        const into = postings.findIndex(
          (p, i) =>
            i !== body.posting_index &&
            p.units.symbol === target.units.symbol &&
            Number(p.units.amount) >= 0 === amount >= 0,
        );
        const survivor = postings[into];
        if (survivor) {
          postings[into] = {
            ...survivor,
            ...money(Number(survivor.units.amount) + amount),
          };
        }
        postings.splice(body.posting_index, 1);
      }
      const next: Transaction = {
        ...stored,
        postings,
        etag: `"${String(Number(stored.etag.replaceAll('"', "")) + 1)}"`,
      };
      ledger.transactions[index] = next;
      return HttpResponse.json<Transaction>(next);
    },
  ),

  ...entries("accounts", "acc"),
  ...entries("balanceAssertions", "bal"),
  ...entries("attachments", "att"),
  ...entries("commodities", "com"),
  ...entries("prices", "prc"),

  // Like the server: any status goes back to being stored.
  http.post(/\/api\/attachments\/([^/]+):upload$/, async ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const name = /attachments\/[^/:]+/.exec(new URL(request.url).pathname)?.[0];
    const stored = ledger.attachments.find((a) => a.name === name);
    if (!name || !stored) return notFound();
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) {
      return apiError(400, "INVALID_ARGUMENT", "NO_FILE", "No file");
    }
    ledger.uploads.push({ name, file: file.name });
    stored.status = "pending_storage";
    return HttpResponse.json<Schemas["AttachmentResource"]>(stored, {
      status: 202,
    });
  }),

  http.get("/api/commodities", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const { items, next_page_token } = page(
      ledger.commodities,
      new URL(request.url).searchParams,
    );
    return HttpResponse.json<Schemas["ListCommoditiesResponse"]>({
      commodities: items,
      next_page_token,
    });
  }),

  http.get("/api/attachments", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const { items, next_page_token } = page(
      ledger.attachments,
      new URL(request.url).searchParams,
    );
    return HttpResponse.json<Schemas["ListAttachmentsResponse"]>({
      attachments: items,
      next_page_token,
    });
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

  // Filtered and ordered as the server does: by date, then name.
  http.get("/api/prices", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const params = new URL(request.url).searchParams;
    let matches;
    try {
      matches = priceFilter(params.get("filter"));
    } catch (error) {
      return invalidArgument("invalid_filter", String(error));
    }
    const prices = ledger.prices
      .filter(matches)
      .toSorted(
        (a, b) =>
          a.price_date.localeCompare(b.price_date) ||
          a.name.localeCompare(b.name),
      );
    if (params.get("order_by") === "price_date desc") prices.reverse();
    const { items, next_page_token } = page(prices, params);
    return HttpResponse.json<Schemas["ListPricesResponse"]>({
      prices: items,
      next_page_token,
    });
  }),

  http.get("/api/importers", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    return HttpResponse.json<Schemas["ListImportersResponse"]>({
      importers: ledger.importers,
      next_page_token: "",
    });
  }),

  http.patch("/api/importers/:id", async ({ request, params }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const stored = ledger.importers.find(
      (i) => i.plugin_name === String(params.id),
    );
    if (!stored) return notFound();
    const body = (await request.json()) as { config?: Record<string, unknown> };
    stored.config = body.config ?? {};
    return HttpResponse.json(stored);
  }),

  http.post(/\/api\/importers\/([^/]+):import$/, async ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    const plugin = /importers\/([^/:]+)/.exec(
      new URL(request.url).pathname,
    )?.[1];
    if (!ledger.importers.some((i) => i.plugin_name === plugin)) {
      return notFound();
    }
    const form = await request.formData();
    const files: Record<string, string> = {};
    let config_override: unknown = null;
    for (const [key, value] of form.entries()) {
      if (value instanceof File) files[key] = value.name;
      else if (key === "config_override") config_override = JSON.parse(value);
    }
    ledger.imports.push({ importer: plugin ?? "", files, config_override });
    return HttpResponse.json<Schemas["ImportResponse"]>({
      result: ledger.importResult,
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

/** Create, update (with the mask) and delete, as the server does for an
 * entity in `collection` other than transactions. */
function entries(
  collection:
    "accounts" | "balanceAssertions" | "attachments" | "commodities" | "prices",
  id: string,
) {
  type Entry = { name: string; etag: string };
  const list = () => ledger[collection] as Entry[];
  const find = (params: Record<string, unknown>) =>
    list().findIndex((e) => e.name === `${collection}/${String(params.id)}`);
  const bump = (etag: string) =>
    `"${String(Number(etag.replaceAll('"', "")) + 1)}"`;
  return [
    http.post(`/api/${collection}`, async ({ request }) => {
      if (!isAuthorized(request)) return unauthenticated();
      const body = (await request.json()) as Record<string, unknown>;
      const created = {
        ...VERSION,
        ...body,
        name: `${collection}/${id}_new_${String(list().length + 1)}`,
        ...(collection === "attachments" && { status: "pending_upload" }),
      };
      list().push(created);
      return HttpResponse.json(created, { status: 201 });
    }),
    http.patch(`/api/${collection}/:id`, async ({ request, params }) => {
      if (!isAuthorized(request)) return unauthenticated();
      const index = find(params);
      const stored = list()[index];
      if (!stored) return notFound();
      const body = (await request.json()) as Record<string, unknown>;
      const etag = body.etag as string | undefined;
      if (etag && etag !== stored.etag) return etagMismatch(etag, stored);
      const mask =
        new URL(request.url).searchParams.get("update_mask") ??
        Object.keys(body).join(",");
      const next = { ...stored, etag: bump(stored.etag) };
      for (const field of mask.split(",")) {
        if (field !== "etag") Object.assign(next, { [field]: body[field] });
      }
      list()[index] = next;
      return HttpResponse.json(next);
    }),
    // Accounts are never deleted, only closed.
    ...(collection === "accounts"
      ? []
      : [
          http.delete(`/api/${collection}/:id`, ({ request, params }) => {
            if (!isAuthorized(request)) return unauthenticated();
            const stored = list()[find(params)];
            if (!stored) return notFound();
            const etag = new URL(request.url).searchParams.get("etag");
            if (etag && etag !== stored.etag) return etagMismatch(etag, stored);
            ledger[collection] = list().filter((e) => e !== stored) as never;
            return new HttpResponse(null, { status: 204 });
          }),
        ]),
  ];
}
