/*
 * What was written on a page is kept in its list until the list is
 * refreshed or its filters change, even once the filters no longer match it
 * (it is then marked). Every write reports here; the page's list adds back
 * what it no longer has.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo } from "react";
import { useReload } from "./ledger";

type Named = { name: string };
type Kept = ReadonlyMap<string, Named>;

const KEY = ["kept"];
const NONE: Kept = new Map();
const NO_NAMES: ReadonlySet<string> = new Set();

/** What follows every write, once the server has answered: the entry is
 * kept (as the server returned it) or, deleted, let go; then its collection
 * (a query key: "transactions", "prices") reloads, with the doctor's
 * issues. */
export function useWritten() {
  const queryClient = useQueryClient();
  const reload = useReload();
  const update = (change: (kept: Map<string, Named>) => void) => {
    queryClient.setQueryData<Kept>(KEY, (kept) => {
      const next = new Map(kept);
      change(next);
      return next;
    });
  };
  return {
    saved(collection: string, entry: Named) {
      update((kept) => kept.set(entry.name, entry));
      reload(collection);
    },
    deleted(collection: string, name: string) {
      update((kept) => kept.delete(name));
      reload(collection);
    },
  };
}

/** The entries written since the page opened or its filters (`filterKey`)
 * last changed, and `refresh` to let them go. */
export function useKept(filterKey: string) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: () => NONE,
    initialData: NONE,
    staleTime: Infinity,
  });
  const refresh = useCallback(() => {
    queryClient.setQueryData(KEY, NONE);
  }, [queryClient]);
  // Before the page paints with its new filters.
  useLayoutEffect(refresh, [filterKey, refresh]);
  // One object while nothing changes: lists memoized on it stay so.
  return useMemo(
    () => ({
      /** The kept entries of one kind, by their resource names' prefix. */
      of: <T extends Named>(collection: string) =>
        [...data.values()].filter((e): e is T =>
          e.name.startsWith(`${collection}/`),
        ),
      has: (name: string) => data.has(name),
      refresh,
    }),
    [data, refresh],
  );
}

/**
 * `list` (newest first, by `date`) with the `kept` entries it no longer
 * has, each where its date puts it; `stale` names them. One older than the
 * last entry loaded waits for its page (`complete`: all are loaded).
 */
export function withKept<T extends Named>(
  list: readonly T[],
  kept: readonly T[],
  date: (entry: T) => string,
  complete: boolean,
): { entries: readonly T[]; stale: ReadonlySet<string> } {
  const names = new Set(list.map((e) => e.name));
  const oldest = list.at(-1);
  const missing = kept.filter(
    (e) =>
      !names.has(e.name) &&
      (complete || (oldest !== undefined && date(e) >= date(oldest))),
  );
  if (missing.length === 0) return { entries: list, stale: NO_NAMES };
  return {
    // A stable sort: on one date, the list's own entries stay first.
    entries: [...list, ...missing].sort((a, b) =>
      date(b).localeCompare(date(a)),
    ),
    stale: new Set(missing.map((e) => e.name)),
  };
}
