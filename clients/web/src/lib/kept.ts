/*
 * What is written on a page, laid over its lists: a save shows only the
 * entry written, as the server returned it (or, saved optimistically, as it
 * was edited until the server answers); no list loads again. A list's
 * entries edited under filters stay in it, marked, until the list is
 * refreshed or its filters change, which reloads it.
 */
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo } from "react";

type Named = { name: string; etag?: string };

/** A written entry: what it shows (none: deleted), the server's last
 * version of it, and the saves of it still on their way. `hidden`: let go
 * while a save was on its way, its answer only updates the lists. */
type Written = {
  collection: string;
  shown: Named | null;
  confirmed: Named | undefined;
  pending: number;
  hidden?: true;
};
type Kept = ReadonlyMap<string, Written>;

const KEY = ["kept"];
const NONE: Kept = new Map();
const NO_NAMES: ReadonlySet<string> = new Set();

const keptOf = (queryClient: QueryClient) =>
  queryClient.getQueryData<Kept>(KEY) ?? NONE;

/** The etag to send for `entry`: the server's latest, as saves come back. */
export const etagOf = (
  queryClient: QueryClient,
  entry: { name: string; etag: string },
): string => keptOf(queryClient).get(entry.name)?.confirmed?.etag ?? entry.etag;

/** A collection loaded whole, with `name` replaced by `entry` (none:
 * taken out), or `entry` added; a paged list is left as loaded. */
function patched(data: unknown, name: string, entry: Named | null): unknown {
  if (!Array.isArray(data)) return data;
  const list = data as Named[];
  if (!entry) return list.filter((e) => e.name !== name);
  return list.some((e) => e.name === name)
    ? list.map((e) => (e.name === name ? entry : e))
    : [...list, entry];
}

/**
 * What every write reports, by its collection (the query key of its lists:
 * "transactions", "accounts"…). A collection loaded whole has the entry
 * replaced in place, for every page that uses it; the doctor's issues
 * reload after each answer.
 */
export function useWritten() {
  const queryClient = useQueryClient();
  const update = (
    name: string,
    change: (written: Written | undefined) => Written | undefined,
  ) => {
    queryClient.setQueryData<Kept>(KEY, (kept = NONE) => {
      const next = new Map(kept);
      const written = change(next.get(name));
      if (written) next.set(name, written);
      else next.delete(name);
      return next;
    });
  };
  const answered = (collection: string, name: string, entry: Named | null) => {
    update(name, (written) => {
      const pending = Math.max(0, (written?.pending ?? 0) - 1);
      if (written?.hidden) {
        // Let go meanwhile: its lists load again, with it as saved.
        void queryClient.invalidateQueries({ queryKey: [collection] });
        return pending > 0
          ? { ...written, confirmed: entry ?? undefined, pending }
          : undefined;
      }
      return {
        collection,
        // A later edit still on its way shows until it is answered.
        shown: pending > 0 && written ? written.shown : entry,
        confirmed: entry ?? undefined,
        pending,
      };
    });
    queryClient.setQueryData([collection], (data: unknown) =>
      patched(data, name, entry),
    );
    void queryClient.invalidateQueries({ queryKey: ["doctor"] });
  };
  return {
    /** Shows `entry` as edited (none: deleted) before the server answers;
     * then `saved`, `deleted` or `failed`. */
    saving(collection: string, name: string, entry: Named | null) {
      update(name, (written) => ({
        collection,
        shown: entry,
        confirmed: written?.confirmed,
        pending: (written?.pending ?? 0) + 1,
      }));
    },
    saved(collection: string, entry: Named) {
      answered(collection, entry.name, entry);
    },
    deleted(collection: string, name: string) {
      answered(collection, name, null);
    },
    /** The server refused: back to its last version. Changed elsewhere
     * (`conflict`), the entry's list reloads to show the current one. */
    failed(collection: string, name: string, conflict = false) {
      update(name, (written) =>
        written?.confirmed && !written.hidden && !conflict
          ? { ...written, shown: written.confirmed, pending: 0 }
          : undefined,
      );
      if (conflict) {
        void queryClient.invalidateQueries({ queryKey: [collection] });
      }
    },
  };
}

/**
 * The entries written since the page opened or its `filters` last changed:
 * `over` lays them over a list; `refresh` lets them go and loads their
 * paged lists afresh (a collection loaded whole already has them). Under
 * filters, every entry written is marked.
 */
export function useKept(filters: object) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => NONE,
    initialData: NONE,
    staleTime: Infinity,
  });
  const filterKey = JSON.stringify(filters);
  const filtered = Object.keys(filters).length > 0;
  const refresh = useCallback(() => {
    const kept = keptOf(queryClient);
    if (kept.size === 0) return;
    const collections = new Set([...kept.values()].map((w) => w.collection));
    // A save still on its way is answered out of view.
    const pending = [...kept].flatMap(([name, w]): [string, Written][] =>
      w.pending > 0 ? [[name, { ...w, hidden: true }]] : [],
    );
    queryClient.setQueryData<Kept>(KEY, new Map(pending));
    // Their cached pages are as loaded before the writes: not shown again.
    for (const collection of collections) {
      void queryClient.resetQueries({
        queryKey: [collection],
        predicate: (query) => !Array.isArray(query.state.data),
      });
    }
  }, [queryClient]);
  // Before the page paints with its new filters.
  useLayoutEffect(refresh, [filterKey, refresh]);
  // One object while nothing changes: lists memoized on it stay so.
  return useMemo(
    () => ({
      /**
       * `list` (newest first, by `date`) as written: entries replaced by
       * their written version, deleted ones out, the written ones it does
       * not have added where their date puts them (one older than its last
       * entry waits for its page, unless the list is `complete`). `marked`
       * names the written entries shown, under filters.
       */
      over<T extends Named>(
        collection: string,
        list: readonly T[],
        date: (entry: T) => string,
        complete: boolean,
      ): { entries: readonly T[]; marked: ReadonlySet<string> } {
        const written = new Map(
          [...data].filter(([, w]) => w.collection === collection && !w.hidden),
        );
        // One moved to a later page is in two of them until reloaded.
        const names = new Set<string>();
        list = list.filter((e) => !names.has(e.name) && names.add(e.name));
        // A written one dated past the loaded ones waits for its page.
        const oldest = list.at(-1);
        const inView = (entry: T) =>
          complete || (oldest !== undefined && date(entry) >= date(oldest));
        const added = [...written.values()].flatMap(({ shown }) => {
          const entry = shown as T | null;
          return entry && !names.has(entry.name) && inView(entry)
            ? [entry]
            : [];
        });
        const entries = [
          ...list.flatMap((e) => {
            const w = written.get(e.name);
            if (!w) return [e];
            const shown = w.shown as T | null;
            return shown && inView(shown) ? [shown] : [];
          }),
          ...added,
        ];
        // A written date may have changed. A stable sort: on one date, the
        // list's own entries stay first.
        entries.sort((a, b) => date(b).localeCompare(date(a)));
        const marked = filtered
          ? new Set(
              entries.flatMap((e) => (written.has(e.name) ? [e.name] : [])),
            )
          : NO_NAMES;
        return { entries, marked };
      },
      refresh,
    }),
    [data, filtered, refresh],
  );
}
