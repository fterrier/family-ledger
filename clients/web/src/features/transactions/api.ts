import {
  type InfiniteData,
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, ApiError, errorMessage } from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { type Account, toUpdateBody } from "./edit";
import {
  type Attachment,
  type BalanceAssertion,
  describe,
  type Transaction,
} from "./rows";

import { type Filters, toListQuery } from "./filter";

export { FILTER_KEYS, type Filters, KINDS, shownKinds } from "./filter";

type Page = { transactions: Transaction[]; next: string | null };

export function useTransactionPages(filters: Filters, enabled = true) {
  return useInfiniteQuery({
    // Keyed on the request: filters the API doesn't see don't refetch.
    queryKey: ["transactions", toListQuery(filters)],
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }): Promise<Page> => {
      const { data, error } = await api.GET("/transactions", {
        params: {
          query: {
            ...toListQuery(filters),
            page_size: 100,
            ...(pageParam && { page_token: pageParam }),
          },
        },
        signal,
      });
      if (!data) throw new ApiError(error);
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
                params: { path: { transaction: transactionId(name) } },
                signal,
              },
            );
            // Deleted since the doctor ran: nothing to show.
            if (response.status === 404) return null;
            if (!data) throw new ApiError(error);
            return data;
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
        page_token = data.next_page_token;
      } while (page_token);
      return accounts;
    },
  });
}

/** All balance assertions; the API cannot filter them yet. */
export function useBalanceAssertions() {
  return useQuery({
    queryKey: ["balance-assertions"],
    staleTime: Infinity,
    queryFn: async () => {
      const assertions: BalanceAssertion[] = [];
      let page_token: string | undefined;
      do {
        const { data, error } = await api.GET("/balanceAssertions", {
          params: {
            query: { page_size: 100, ...(page_token && { page_token }) },
          },
        });
        if (!data) throw new ApiError(error);
        assertions.push(...data.balance_assertions);
        page_token = data.next_page_token;
      } while (page_token);
      return assertions;
    },
  });
}

/** All attachments; the API cannot filter them yet. */
export function useAttachments() {
  return useQuery({
    queryKey: ["attachments"],
    staleTime: Infinity,
    queryFn: async () => {
      const attachments: Attachment[] = [];
      let page_token: string | undefined;
      do {
        const { data, error } = await api.GET("/attachments", {
          params: {
            query: { page_size: 100, ...(page_token && { page_token }) },
          },
        });
        if (!data) throw new ApiError(error);
        attachments.push(...data.attachments);
        page_token = data.next_page_token;
      } while (page_token);
      return attachments;
    },
  });
}

export type DoctorIssue = components["schemas"]["DoctorIssue"];

/** Doctor issues by target resource name. Runs in the background; refreshed
 * after every save, never blocking an edit. */
export function useDoctorIssues() {
  return useQuery({
    queryKey: ["doctor"],
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await api.POST("/ledger:doctor", { body: {} });
      if (!data) throw new ApiError(error);
      const byTarget = new Map<string, DoctorIssue[]>();
      for (const issue of data.issues ?? []) {
        if (!issue.target) continue;
        byTarget.set(issue.target, [
          ...(byTarget.get(issue.target) ?? []),
          issue,
        ]);
      }
      return byTarget;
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

export const transactionId = (name: string) =>
  name.replace(/^transactions\//, "");

/** A transaction as the dialog writes it: postings may leave out an amount
 * (the server fills it in). */
export type TransactionInput =
  components["schemas"]["TransactionNormalizeData"];

/** Creates a transaction, or (with `name`) writes the masked fields of one.
 * Not optimistic: the dialog waits for the server's answer. */
export function useWriteTransaction() {
  const queryClient = useQueryClient();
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
        const { data, error } = await api.POST("/transactions", { body });
        if (!data) throw new ApiError(error);
        return data;
      }
      const { data, error } = await api.PATCH("/transactions/{transaction}", {
        params: {
          path: { transaction: transactionId(update.name) },
          query: { update_mask: update.mask },
        },
        body: {
          ...body,
          etag: cachedEtag(queryClient, update.name) ?? update.etag,
        },
      });
      if (!data) throw new ApiError(error);
      return data;
    },
    onSuccess: (saved, { update }) => {
      if (update) replaceTransaction(queryClient, saved);
      else void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["doctor"] });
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
  return useMutation({
    scope: { id: "transaction-edits" },
    mutationFn: async ({ transaction, postingIndex, amount }: SplitChange) => {
      const etag =
        cachedEtag(queryClient, transaction.name) ?? transaction.etag;
      const path = { transaction: transactionId(transaction.name) };
      const { data, error } =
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
            });
      if (!data) throw new ApiError(error);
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
      void queryClient.invalidateQueries({ queryKey: ["doctor"] });
    },
  });
}

/** Deletes a transaction, removing it from the list at once. A failure
 * (such as a change made elsewhere) reloads the list from the server. */
export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (transaction: Transaction) => {
      const { error, response } = await api.DELETE(
        "/transactions/{transaction}",
        {
          params: {
            path: { transaction: transactionId(transaction.name) },
            query: {
              etag:
                cachedEtag(queryClient, transaction.name) ?? transaction.etag,
            },
          },
        },
      );
      if (!response.ok) throw new ApiError(error);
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["doctor"] });
    },
  });
}

/** Merges two transactions on the server, which replaces them with one; the
 * list then reloads. Etags make a change made elsewhere fail the merge. */
export function useMergeTransactions(onError: (message: string) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      primary,
      secondary,
    }: {
      primary: Transaction;
      secondary: Transaction;
    }) => {
      const { data, error } = await api.POST("/transactions:merge", {
        body: {
          primary_transaction: primary.name,
          primary_etag: primary.etag,
          secondary_transaction: secondary.name,
          secondary_etag: secondary.etag,
        },
      });
      if (!data) throw new ApiError(error);
      return data;
    },
    onError: (error) => {
      onError(`Could not merge: ${errorMessage(error)}`);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["doctor"] });
    },
  });
}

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
      // Earlier saves in this queue may have changed the version since the
      // edit was made; send the latest one this page has from the server.
      const etag =
        cachedEtag(queryClient, transaction.name) ?? transaction.etag;
      const { data, error } = await api.PATCH("/transactions/{transaction}", {
        params: {
          path: { transaction: transactionId(transaction.name) },
          query: { update_mask: mask },
        },
        body: { ...toUpdateBody(transaction), etag },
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
        `Could not save ${describe(transaction)}: ${errorMessage(error)}`,
      );
      // Changed elsewhere: show the current version.
      if (error instanceof ApiError && error.reason === "ETAG_MISMATCH") {
        void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      }
    },
    onSuccess: (saved) => {
      replaceTransaction(queryClient, saved);
      void queryClient.invalidateQueries({ queryKey: ["doctor"] });
    },
  });
}

export type BalanceInput = components["schemas"]["BalanceAssertionCreate"];
export type AttachmentInput = components["schemas"]["AttachmentCreate"];

/**
 * Writes balance assertions and attachments: create, update (every field the
 * dialogs edit, with the etag they were read at), upload an attachment's file
 * and delete. Each reloads its list and the doctor's issues.
 */
export function useEntryWrites() {
  const queryClient = useQueryClient();
  const reload = (key: "balance-assertions" | "attachments") => {
    void queryClient.invalidateQueries({ queryKey: [key] });
    void queryClient.invalidateQueries({ queryKey: ["doctor"] });
  };
  const id = (name: string) => name.slice(name.indexOf("/") + 1);
  const ok = <T>({ data, error }: { data?: T; error?: unknown }): T => {
    if (!data) throw new ApiError(error);
    return data;
  };
  const gone = ({
    error,
    response,
  }: {
    error?: unknown;
    response: Response;
  }) => {
    if (!response.ok) throw new ApiError(error);
  };
  return {
    async saveBalance(stored: BalanceAssertion | null, body: BalanceInput) {
      const saved = ok(
        stored
          ? await api.PATCH("/balanceAssertions/{balance_assertion}", {
              params: {
                path: { balance_assertion: id(stored.name) },
                query: { update_mask: "account,assertion_date,amount" },
              },
              body: { ...body, etag: stored.etag },
            })
          : await api.POST("/balanceAssertions", { body }),
      );
      reload("balance-assertions");
      return saved;
    },
    async deleteBalance(stored: BalanceAssertion) {
      gone(
        await api.DELETE("/balanceAssertions/{balance_assertion}", {
          params: {
            path: { balance_assertion: id(stored.name) },
            query: { etag: stored.etag },
          },
        }),
      );
      reload("balance-assertions");
    },
    async saveAttachment(stored: Attachment | null, body: AttachmentInput) {
      const saved = ok(
        stored
          ? await api.PATCH("/attachments/{attachment}", {
              params: {
                path: { attachment: id(stored.name) },
                query: {
                  update_mask:
                    "account,attachment_date,original_filename,media_type",
                },
              },
              body: { ...body, etag: stored.etag },
            })
          : await api.POST("/attachments", { body }),
      );
      reload("attachments");
      return saved;
    },
    /** Sends the file to storage; the attachment is stored a while later. */
    async upload(stored: Attachment, file: File) {
      const saved = ok(
        await api.POST("/attachments/{attachment}:upload", {
          params: { path: { attachment: id(stored.name) } },
          // The schema types a file part as a string.
          body: { file: file as unknown as string },
          bodySerializer: () => {
            const form = new FormData();
            form.append("file", file);
            return form;
          },
        }),
      );
      reload("attachments");
      return saved;
    },
    async deleteAttachment(stored: Attachment) {
      gone(
        await api.DELETE("/attachments/{attachment}", {
          params: {
            path: { attachment: id(stored.name) },
            query: { etag: stored.etag },
          },
        }),
      );
      reload("attachments");
    },
  };
}
