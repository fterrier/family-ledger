import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, ApiError, errorMessage } from "../../lib/api";
import { type Account, toUpdateBody } from "./edit";
import { type Row, type Transaction, toRows } from "./rows";

export const FILTER_KEYS = [
  "from_date",
  "to_date",
  "account_name",
  "currency",
] as const;
export type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

type Page = { transactions: Transaction[]; next: string | null };

// Rows are derived once per page object; an edit replaces only its own page.
const pageRows = new WeakMap<Page, Row[]>();
export function rowsOf(page: Page): Row[] {
  let rows = pageRows.get(page);
  if (!rows) {
    rows = page.transactions.flatMap(toRows);
    pageRows.set(page, rows);
  }
  return rows;
}

export function useTransactionPages(filters: Filters) {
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
      if (!data) throw new ApiError(error);
      return {
        transactions: data.transactions,
        next: data.next_page_token ?? null,
      };
    },
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: (previous) => previous,
  });
}

/** All accounts, fetched once per session (they rarely change). */
export function useAccounts() {
  return useQuery({
    queryKey: ["accounts"],
    staleTime: Infinity,
    queryFn: async () => {
      const accounts: Account[] = [];
      let page_token: string | undefined;
      do {
        const { data, error } = await api.GET("/accounts", {
          params: {
            query: { page_size: 100, ...(page_token && { page_token }) },
          },
        });
        if (!data) throw new ApiError(error);
        accounts.push(...data.accounts);
        page_token = data.next_page_token ?? undefined;
      } while (page_token);
      return accounts;
    },
  });
}

function replaceTransaction(
  queryClient: QueryClient,
  transaction: Transaction,
) {
  queryClient.setQueriesData<InfiniteData<Page>>(
    { queryKey: ["transactions"] },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) =>
          page.transactions.some((t) => t.name === transaction.name)
            ? {
                ...page,
                transactions: page.transactions.map((t) =>
                  t.name === transaction.name ? transaction : t,
                ),
              }
            : page,
        ),
      },
  );
}

const transactionId = (name: string) => name.replace(/^transactions\//, "");

/** Saves an edited transaction optimistically; rolls back on failure. */
export function useSaveTransaction(onError: (message: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    // Saves run one at a time, in the order they were made.
    scope: { id: "transaction-edits" },
    mutationFn: async ({
      transaction,
      mask,
    }: {
      transaction: Transaction;
      mask: string;
    }) => {
      const { data, error } = await api.PATCH("/transactions/{transaction}", {
        params: { path: { transaction: transactionId(transaction.name) } },
        body: { transaction: toUpdateBody(transaction), update_mask: mask },
      });
      if (!data) throw new ApiError(error);
      return data;
    },
    onMutate: async ({ transaction }) => {
      await queryClient.cancelQueries({ queryKey: ["transactions"] });
      const previous = queryClient.getQueriesData<InfiniteData<Page>>({
        queryKey: ["transactions"],
      });
      replaceTransaction(queryClient, transaction);
      return { previous };
    },
    onError: (error, { transaction }, context) => {
      for (const [key, data] of context?.previous ?? []) {
        queryClient.setQueryData(key, data);
      }
      onError(
        `Could not save ${transaction.payee ?? "transaction"}: ${errorMessage(error)}`,
      );
    },
    onSuccess: (saved) => {
      replaceTransaction(queryClient, saved);
    },
  });
}
