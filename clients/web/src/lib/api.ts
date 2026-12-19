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
