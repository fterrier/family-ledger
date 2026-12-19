import createClient from "openapi-fetch";
import type { paths } from "./api-schema";
import { getToken } from "./token";

/** Typed API client; nginx (prod) or the Vite dev server proxies /api. */
export const api = createClient<paths>({ baseUrl: "/api" });

api.use({
  onRequest({ request }) {
    const token = getToken();
    if (token && !request.headers.has("Authorization")) {
      request.headers.set("Authorization", `Bearer ${token}`);
    }
    return request;
  },
});

/** An API error response, carrying the server's `detail.message` when present. */
export class ApiError extends Error {
  constructor(body: unknown) {
    const detail = (body as { detail?: { message?: unknown } } | undefined)
      ?.detail;
    super(
      typeof detail?.message === "string" ? detail.message : "Unexpected error",
    );
  }
}

export const errorMessage = (error: unknown): string =>
  error instanceof ApiError ? error.message : "Cannot reach the API";
