import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { type Row, toRows } from "./rows";

export const FILTER_KEYS = [
  "from_date",
  "to_date",
  "account_name",
  "currency",
] as const;
export type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

type Page = { rows: Row[]; next: string | null };

export function useTransactionRows(filters: Filters) {
  return useInfiniteQuery({
    queryKey: ["transactions", filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }): Promise<Page> => {
      const { data, error } = await api.GET("/transactions", {
        params: {
          query: {
            ...filters,
            order: "desc",
            page_size: 100,
            ...(pageParam && { page_token: pageParam }),
          },
        },
        signal,
      });
      if (!data) throw new Error(JSON.stringify(error));
      // Rows are derived once per fetched page, not on every render.
      return {
        rows: data.transactions.flatMap(toRows),
        next: data.next_page_token ?? null,
      };
    },
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: (previous) => previous,
  });
}
