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

/** An API error response, carrying the server's `detail` when present. */
export class ApiError extends Error {
  readonly code: string | undefined;

  constructor(body: unknown) {
    const detail = (
      body as { detail?: { code?: unknown; message?: unknown } } | undefined
    )?.detail;
    super(
      typeof detail?.message === "string" ? detail.message : "Unexpected error",
    );
    this.code = typeof detail?.code === "string" ? detail.code : undefined;
  }
}

export const errorMessage = (error: unknown): string =>
  error instanceof ApiError ? error.message : "Cannot reach the API";
