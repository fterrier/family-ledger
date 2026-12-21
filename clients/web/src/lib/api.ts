import createClient from "openapi-fetch";
import type { components, paths } from "./api-schema";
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

type ErrorBody = Partial<components["schemas"]["ErrorResponse"]> | null;

/** An API error response (AIP-193), with its ErrorInfo `reason`, such as
 * "ETAG_MISMATCH". */
export class ApiError extends Error {
  readonly reason: string | undefined;

  constructor(body: unknown) {
    const error = typeof body === "object" ? (body as ErrorBody)?.error : null;
    super(error?.message ?? "Unexpected error");
    this.reason = error?.details[0]?.reason;
  }
}

export const errorMessage = (error: unknown): string =>
  error instanceof ApiError ? error.message : "Cannot reach the API";
