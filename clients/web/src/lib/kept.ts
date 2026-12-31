/*
 * What is written on a page, laid over its lists: a save shows only the
 * entry written, as the server returned it (or, saved optimistically, as it
 * was edited until the server answers); no list loads again. Entries
 * edited stay where they were, marked, until the list is refreshed or its
 * filters change, which reloads it.
 */
import {
  type QueryClient,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";

type Named = { name: string; etag?: string };

/** A written entry: what it shows (none: deleted), the server's last
 * version of it, the saves of it still on their way, and its lists' version
 * before the first write (none: new), which says where it stays. `hidden`:
 * let go while a save was on its way, its answer only updates the lists. */
type Written = {
  collection: string;
  shown: Named | null;
  confirmed: Named | undefined;
  pending: number;
  listed: Named | undefined;
  hidden?: true;
};
type Kept = ReadonlyMap<string, Written>;

const KEY = ["kept"];
const NONE: Kept = new Map();
/** Above every date: where a new entry past the loaded ones shows. */
const TOP = "\uffff";

const isNamed = (value: unknown): value is Named =>
  typeof value === "object" && value !== null && "name" in value;

/** The entry `name` in a list's data: an array of entries, or of pages
 * holding them. */
function find(data: unknown, name: string): Named | undefined {
  if (isNamed(data)) return data.name === name ? data : undefined;
  if (typeof data !== "object" || data === null) return undefined;
  for (const value of Object.values(data)) {
    const found = find(value, name);
    if (found) return found;
  }
  return undefined;
}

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
  /** `name` as the lists on screen have it (another filter's, cached,
   * may be out of date). */
  const listed = (collection: string, name: string) => {
    for (const [, data] of queryClient.getQueriesData({
      queryKey: [collection],
      type: "active",
    })) {
      const found = find(data, name);
      if (found) return found;
    }
    return undefined;
  };
  const update = (
    collection: string,
    name: string,
    change: (written: Written) => Written | undefined,
  ) => {
    queryClient.setQueryData<Kept>(KEY, (kept = NONE) => {
      const next = new Map(kept);
      const written = change(
        next.get(name) ?? {
          collection,
          shown: null,
          confirmed: undefined,
          pending: 0,
          listed: listed(collection, name),
        },
      );
      if (written) next.set(name, written);
      else next.delete(name);
      return next;
    });
  };
  const answered = (collection: string, name: string, entry: Named | null) => {
    update(collection, name, (written) => {
      const pending = Math.max(0, written.pending - 1);
      if (written.hidden) {
        // Let go meanwhile: its lists load again, with it as saved.
        void queryClient.invalidateQueries({ queryKey: [collection] });
        return pending > 0
          ? { ...written, confirmed: entry ?? undefined, pending }
          : undefined;
      }
      return {
        ...written,
        // A later edit still on its way shows until it is answered.
        shown: pending > 0 ? written.shown : entry,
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
      update(collection, name, ({ hidden, ...written }) => ({
        ...written,
        // Let go meanwhile: it stays where the reloaded list has it.
        listed: hidden ? listed(collection, name) : written.listed,
        shown: entry,
        pending: written.pending + 1,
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
      update(collection, name, (written) =>
        written.confirmed && !written.hidden && !conflict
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
 * paged lists afresh (a collection loaded whole already has them). Every
 * entry written is marked.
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
  // The new entries shown on top (dated past the loaded ones): they stay
  // there as more pages load.
  const onTop = useRef(new Set<string>());
  const refresh = useCallback(() => {
    onTop.current.clear();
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
       * `list` (newest first, by `date`) as written: entries replaced, where
       * they were, by their written version, deleted ones out, new ones
       * added where their date puts them (on top if older than the last
       * entry, unless the list is `complete`). `at` dates the written entries
       * shown at another date's place; `marked` names them all.
       */
      over<T extends Named>(
        collection: string,
        list: readonly T[],
        date: (entry: T) => string,
        complete: boolean,
      ): {
        entries: readonly T[];
        at: ReadonlyMap<string, string>;
        marked: ReadonlySet<string>;
      } {
        const written = new Map(
          [...data].filter(([, w]) => w.collection === collection && !w.hidden),
        );
        // One moved to a later page is in two of them until reloaded.
        const names = new Set<string>();
        list = list.filter((e) => !names.has(e.name) && names.add(e.name));
        const oldest = list.at(-1);
        const inView = (day: string) =>
          complete || (oldest !== undefined && day >= date(oldest));
        // Where each written one shows: where its lists had it, a new one at
        // its date (on top if past the loaded ones).
        const at = new Map<string, string>();
        for (const [name, { shown, listed }] of written) {
          if (!shown) continue;
          const day = date((listed ?? shown) as T);
          if (!listed && (onTop.current.has(name) || !inView(day))) {
            onTop.current.add(name);
            at.set(name, TOP);
          } else at.set(name, day);
        }
        const placeOf = (e: T) => at.get(e.name) ?? date(e);
        // Those still listed where they were stay in place; one listed again
        // since, at its new date, moves back.
        const entries = list.flatMap((e) =>
          !written.has(e.name)
            ? [e]
            : at.get(e.name) === date(e)
              ? [written.get(e.name)?.shown as T]
              : [],
        );
        const placed = new Set(entries.map((e) => e.name));
        for (const [name, day] of at) {
          if (placed.has(name) || !inView(day)) continue;
          const index = entries.findIndex((e) => placeOf(e) < day);
          entries.splice(
            index < 0 ? entries.length : index,
            0,
            written.get(name)?.shown as T,
          );
        }
        const shownNames = new Set(entries.map((e) => e.name));
        return {
          entries,
          at: new Map(
            [...at].filter(
              ([name, day]) =>
                shownNames.has(name) &&
                day !== date(written.get(name)?.shown as T),
            ),
          ),
          marked: new Set([...written.keys()].filter((n) => shownNames.has(n))),
        };
      },
      refresh,
    }),
    [data, refresh],
  );
}
