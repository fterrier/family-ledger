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

/** An AIP-193 error body, read defensively: a proxy may send anything. */
type ErrorBody = {
  error?: { message?: string; details?: { reason?: string }[] };
} | null;

/** An API error response (AIP-193), with its ErrorInfo `reason`, such as
 * "ETAG_MISMATCH". */
export class ApiError extends Error {
  readonly reason: string | undefined;

  constructor(body: unknown) {
    const error = typeof body === "object" ? (body as ErrorBody)?.error : null;
    super(error?.message ?? "Unexpected error");
    this.reason = error?.details?.[0]?.reason;
  }
}

/** What went wrong, to show: fetch fails with a TypeError when the API
 * cannot be reached; other errors are the API's or a light check's. */
export const errorMessage = (error: unknown): string =>
  error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : "Cannot reach the API";
