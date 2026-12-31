import { MemoryRouter } from "react-router";
import { onTestFinished } from "vitest";
import { render } from "vitest-browser-react";
import { AppProvider } from "../app/provider";
import { AppRoutes } from "../app/routes";
import { createQueryClient } from "../lib/query-client";
import { clearToken, setToken } from "../lib/token";
import { TEST_TOKEN } from "./mocks/handlers";

export { TEST_TOKEN };
export { worker } from "./mocks/worker";
import { worker } from "./mocks/worker";

/** The requests sent from now on to the API with `method` whose path (after
 * /api) matches `path`, as their paths and queries. */
export function requests(method: string, path: RegExp): string[] {
  const seen: string[] = [];
  const listener = ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    const at = url.pathname.replace(/^\/api/, "");
    if (request.method === method && path.test(at)) {
      seen.push(at + url.search);
    }
  };
  worker.events.on("request:start", listener);
  onTestFinished(() => {
    worker.events.removeListener("request:start", listener);
  });
  return seen;
}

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
  const { queries } = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ queries: { ...queries, retry: false } });
  return render(
    <AppProvider queryClient={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProvider>,
  );
}
