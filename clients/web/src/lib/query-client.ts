import { QueryClient } from "@tanstack/react-query";

/** Lists load when their page opens and on Refresh, never on their own (on
 * window focus or back online): a save shows only the entry written
 * (lib/kept). */
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: false, refetchOnReconnect: false },
    },
  });
