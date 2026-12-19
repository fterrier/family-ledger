import { MemoryRouter } from "react-router";
import { render } from "vitest-browser-react";
import { AppProvider } from "../app/provider";
import { AppRoutes } from "../app/routes";
import { createQueryClient } from "../lib/query-client";
import { clearToken, setToken } from "../lib/token";
import { TEST_TOKEN } from "./mocks/handlers";

export { TEST_TOKEN };
export { worker } from "./mocks/worker";

interface RenderAppOptions {
  /** Initial URL. */
  url?: string;
  /** Stored API token; `null` renders the app as if never connected. */
  token?: string | null;
}

/** Renders the whole app at `url` with real providers and a fresh query cache. */
export function renderApp({
  url = "/",
  token = TEST_TOKEN,
}: RenderAppOptions = {}) {
  if (token === null) clearToken();
  else setToken(token);
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  return render(
    <AppProvider queryClient={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProvider>,
  );
}
