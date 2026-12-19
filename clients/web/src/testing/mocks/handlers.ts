import { http, HttpResponse } from "msw";
import type { components } from "../../lib/api-schema";
import { ledger } from "./ledger";

export const TEST_TOKEN = "test-token";

type ListAccountsResponse = components["schemas"]["ListAccountsResponse"];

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

export const handlers = [
  http.get("/api/accounts", ({ request }) => {
    if (!isAuthorized(request)) return unauthenticated();
    return HttpResponse.json<ListAccountsResponse>({
      accounts: ledger.accounts,
    });
  }),
];
