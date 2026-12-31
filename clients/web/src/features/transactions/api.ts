import {
  type InfiniteData,
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  api,
  ApiError,
  done,
  errorMessage,
  ok,
  resourceId,
} from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { useWritten } from "../../lib/kept";
import { useCollection } from "../../lib/ledger";
import { toUpdateBody } from "./edit";
import { type Filters, toListQuery } from "./filter";
import {
  type Attachment,
  type BalanceAssertion,
  describe,
  type Transaction,
} from "./rows";

type Page = { transactions: Transaction[]; next: string | null };

export function useTransactionPages(filters: Filters, enabled = true) {
  return useInfiniteQuery({
    // Keyed on the request: filters the API doesn't see don't refetch.
    queryKey: ["transactions", toListQuery(filters)],
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }): Promise<Page> => {
      const data = ok(
        await api.GET("/transactions", {
          params: {
            query: {
              ...toListQuery(filters),
              page_size: 100,
              ...(pageParam && { page_token: pageParam }),
            },
          },
          signal,
        }),
      );
      return {
        transactions: data.transactions,
        next: data.next_page_token || null, // "" is the last page
      };
    },
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: (previous) => previous,
  });
}

/** The given transactions, loaded by name four at a time, newest first.
 * Shaped like the paged list so optimistic edits update it the same way. */
export function useTransactionsByName(names: string[], enabled: boolean) {
  return useQuery({
    queryKey: ["transactions", "by-name", names],
    enabled,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<InfiniteData<Page>> => {
      const transactions: Transaction[] = [];
      for (let i = 0; i < names.length; i += 4) {
        const batch = await Promise.all(
          names.slice(i, i + 4).map(async (name) => {
            const { data, error, response } = await api.GET(
              "/transactions/{transaction}",
              {
                params: { path: { transaction: resourceId(name) } },
                signal,
              },
            );
            // Deleted since the doctor ran: nothing to show.
            if (response.status === 404) return null;
            return ok({ data, error });
          }),
        );
        transactions.push(...batch.filter((t) => t !== null));
      }
      transactions.sort((a, b) =>
        b.transaction_date.localeCompare(a.transaction_date),
      );
      return { pages: [{ transactions, next: null }], pageParams: [undefined] };
    },
  });
}

/** All balance assertions; the API cannot filter them yet. */
export const useBalanceAssertions = () =>
  useCollection("balance-assertions", async (query) => {
    const data = ok(await api.GET("/balanceAssertions", { params: { query } }));
    return { items: data.balance_assertions, next: data.next_page_token };
  });

/** All attachments; the API cannot filter them yet. */
export const useAttachments = () =>
  useCollection("attachments", async (query) => {
    const data = ok(await api.GET("/attachments", { params: { query } }));
    return { items: data.attachments, next: data.next_page_token };
  });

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

function cachedEtag(queryClient: QueryClient, name: string) {
  for (const [, data] of queryClient.getQueriesData<InfiniteData<Page>>({
    queryKey: ["transactions"],
  })) {
    for (const page of data?.pages ?? []) {
      const found = page.transactions.find((t) => t.name === name);
      if (found) return found.etag;
    }
  }
  return undefined;
}

/** A transaction as the dialog writes it: postings may leave out an amount
 * (the server fills it in). */
export type TransactionInput =
  components["schemas"]["TransactionNormalizeData"];

/** Creates a transaction, or (with `name`) writes the masked fields of one.
 * Not optimistic: the dialog waits for the server's answer. */
export function useWriteTransaction() {
  const queryClient = useQueryClient();
  const written = useWritten();
  return useMutation({
    scope: { id: "transaction-edits" },
    mutationFn: async ({
      body,
      update,
    }: {
      body: TransactionInput;
      update?: { name: string; etag: string; mask: string };
    }) => {
      if (!update) {
        const data = ok(await api.POST("/transactions", { body }));
        return data;
      }
      const data = ok(
        await api.PATCH("/transactions/{transaction}", {
          params: {
            path: { transaction: resourceId(update.name) },
            query: { update_mask: update.mask },
          },
          body: {
            ...body,
            etag: cachedEtag(queryClient, update.name) ?? update.etag,
          },
        }),
      );
      return data;
    },
    onSuccess: (saved, { update }) => {
      if (update) replaceTransaction(queryClient, saved);
      written.saved("transactions", saved);
    },
    onError: (error) => {
      // Changed elsewhere: show the current version.
      if (error instanceof ApiError && error.reason === "ETAG_MISMATCH") {
        void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      }
    },
  });
}

export type SplitChange = {
  transaction: Transaction;
  postingIndex: number;
  /** The amount to split off, signed like the posting; none to unsplit. */
  amount?: string;
};

/** Splits a posting (or unsplits it) on the server, which does the
 * arithmetic; the list shows the result when it comes back. */
export function useSplitPosting(onError: (message: string) => void) {
  const queryClient = useQueryClient();
  const written = useWritten();
  return useMutation({
    scope: { id: "transaction-edits" },
    mutationFn: async ({ transaction, postingIndex, amount }: SplitChange) => {
      const etag =
        cachedEtag(queryClient, transaction.name) ?? transaction.etag;
      const path = { transaction: resourceId(transaction.name) };
      const data = ok(
        amount === undefined
          ? await api.POST("/transactions/{transaction}:unsplit", {
              params: { path },
              body: { etag, posting_index: postingIndex },
            })
          : await api.POST("/transactions/{transaction}:split", {
              params: { path },
              body: {
                etag,
                posting_index: postingIndex,
                split_off_amount: amount,
              },
            }),
      );
      return data;
    },
    onError: (error, { transaction, amount }) => {
      const verb = amount === undefined ? "unsplit" : "split";
      onError(
        `Could not ${verb} ${describe(transaction)}: ${errorMessage(error)}`,
      );
      if (error instanceof ApiError && error.reason === "ETAG_MISMATCH") {
        void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      }
    },
    onSuccess: (saved) => {
      replaceTransaction(queryClient, saved);
      written.saved("transactions", saved);
    },
  });
}

/** Deletes a transaction, removing it from the list at once. A failure
 * (such as a change made elsewhere) reloads the list from the server. */
export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  const written = useWritten();
  return useMutation({
    mutationFn: async (transaction: Transaction) => {
      done(
        await api.DELETE("/transactions/{transaction}", {
          params: {
            path: { transaction: resourceId(transaction.name) },
            query: {
              etag:
                cachedEtag(queryClient, transaction.name) ?? transaction.etag,
            },
          },
        }),
      );
    },
    onMutate: async (transaction) => {
      await queryClient.cancelQueries({ queryKey: ["transactions"] });
      queryClient.setQueriesData<InfiniteData<Page>>(
        { queryKey: ["transactions"] },
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              transactions: page.transactions.filter(
                (t) => t.name !== transaction.name,
              ),
            })),
          },
      );
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
    onSuccess: (_, transaction) => {
      written.deleted("transactions", transaction.name);
    },
  });
}

/** Merges two transactions on the server, which replaces them with one; the
 * list then reloads. Etags make a change made elsewhere fail the merge. */
export function useMergeTransactions(onError: (message: string) => void) {
  const queryClient = useQueryClient();
  const written = useWritten();
  return useMutation({
    mutationFn: async ({
      primary,
      secondary,
    }: {
      primary: Transaction;
      secondary: Transaction;
    }) => {
      const data = ok(
        await api.POST("/transactions:merge", {
          body: {
            primary_transaction: primary.name,
            primary_etag: primary.etag,
            secondary_transaction: secondary.name,
            secondary_etag: secondary.etag,
          },
        }),
      );
      return data;
    },
    onError: (error) => {
      onError(`Could not merge: ${errorMessage(error)}`);
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
    onSuccess: (merged, { primary, secondary }) => {
      written.deleted("transactions", primary.name);
      written.deleted("transactions", secondary.name);
      written.saved("transactions", merged);
    },
  });
}

/** Saves an edited transaction optimistically; rolls back on failure. */
export function useSaveTransaction(onError: (message: string) => void) {
  const queryClient = useQueryClient();
  const written = useWritten();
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
      // Earlier saves in this queue may have changed the version since the
      // edit was made; send the latest one this page has from the server.
      const etag =
        cachedEtag(queryClient, transaction.name) ?? transaction.etag;
      const data = ok(
        await api.PATCH("/transactions/{transaction}", {
          params: {
            path: { transaction: resourceId(transaction.name) },
            query: { update_mask: mask },
          },
          body: { ...toUpdateBody(transaction), etag },
        }),
      );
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
        `Could not save ${describe(transaction)}: ${errorMessage(error)}`,
      );
      // Changed elsewhere: show the current version.
      if (error instanceof ApiError && error.reason === "ETAG_MISMATCH") {
        void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      }
    },
    onSuccess: (saved) => {
      replaceTransaction(queryClient, saved);
      written.saved("transactions", saved);
    },
  });
}

export type BalanceInput = components["schemas"]["BalanceAssertionCreate"];
export type AttachmentInput = components["schemas"]["AttachmentCreate"];

/**
 * Writes balance assertions and attachments: create, update (every field
 * the dialogs edit, with the etag they were read at), upload an
 * attachment's file, and delete. Each reloads its list and the doctor's
 * issues.
 */
export function useEntryWrites() {
  const written = useWritten();
  return {
    async saveBalance(stored: BalanceAssertion | null, body: BalanceInput) {
      const saved = ok(
        stored
          ? await api.PATCH("/balanceAssertions/{balance_assertion}", {
              params: {
                path: { balance_assertion: resourceId(stored.name) },
                query: { update_mask: "account,assertion_date,amount" },
              },
              body: { ...body, etag: stored.etag },
            })
          : await api.POST("/balanceAssertions", { body }),
      );
      written.saved("balance-assertions", saved);
      return saved;
    },
    async deleteBalance(stored: BalanceAssertion) {
      done(
        await api.DELETE("/balanceAssertions/{balance_assertion}", {
          params: {
            path: { balance_assertion: resourceId(stored.name) },
            query: { etag: stored.etag },
          },
        }),
      );
      written.deleted("balance-assertions", stored.name);
    },
    async saveAttachment(stored: Attachment | null, body: AttachmentInput) {
      const saved = ok(
        stored
          ? await api.PATCH("/attachments/{attachment}", {
              params: {
                path: { attachment: resourceId(stored.name) },
                query: {
                  update_mask:
                    "account,attachment_date,original_filename,media_type",
                },
              },
              body: { ...body, etag: stored.etag },
            })
          : await api.POST("/attachments", { body }),
      );
      written.saved("attachments", saved);
      return saved;
    },
    /** Sends the file to storage; the attachment is stored a while later. */
    async upload(stored: Attachment, file: File) {
      const saved = ok(
        await api.POST("/attachments/{attachment}:upload", {
          params: { path: { attachment: resourceId(stored.name) } },
          // The schema types a file part as a string.
          body: { file: file as unknown as string },
          bodySerializer: () => {
            const form = new FormData();
            form.append("file", file);
            return form;
          },
        }),
      );
      written.saved("attachments", saved);
      return saved;
    },
    async deleteAttachment(stored: Attachment) {
      done(
        await api.DELETE("/attachments/{attachment}", {
          params: {
            path: { attachment: resourceId(stored.name) },
            query: { etag: stored.etag },
          },
        }),
      );
      written.deleted("attachments", stored.name);
    },
  };
}
