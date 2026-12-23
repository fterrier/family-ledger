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

/** A response's data, or the API error it carries. */
export function ok<T>({
  data,
  error,
}: {
  data?: T | undefined;
  error?: unknown;
}): T {
  if (!data) throw new ApiError(error);
  return data;
}

/** A response without data (a delete): throws its API error if it
 * failed. */
export function done({
  error,
  response,
}: {
  error?: unknown;
  response: Response;
}): void {
  if (!response.ok) throw new ApiError(error);
}

/** The id in a resource name: "accounts/acc-1" → "acc-1". */
export const resourceId = (name: string) => name.slice(name.indexOf("/") + 1);

type PageQuery = { page_size: number; page_token?: string };

/** Every item of a paged list (AIP-158), fetched page by page. */
export async function listAll<T>(
  page: (query: PageQuery) => Promise<{ items: T[]; next: string }>,
): Promise<T[]> {
  const items: T[] = [];
  let page_token = "";
  do {
    const next = await page({
      page_size: 100,
      ...(page_token ? { page_token } : {}),
    });
    items.push(...next.items);
    page_token = next.next;
  } while (page_token);
  return items;
}
