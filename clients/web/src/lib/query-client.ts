import { QueryClient } from "@tanstack/react-query";

/** Coming back to the window loads nothing again: a list loads when its
 * page opens, on Refresh, or when the connection comes back; a save shows
 * only the entry written (lib/kept). */
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false } },
  });
