import { type ReactNode, useEffect, useRef } from "react";
import { cx } from "../lib/cx";
import styles from "./list.module.css";

/** A column's header: its label, and the class its cells share (such as
 * an amount column's). */
type Header = string | { label: string; className: string | undefined };

/** A page's list: its column `headers` on top (and one over the rows'
 * actions), a `status` while there are no rows to show, then the rows
 * (ListRow). `columns` is the class that sizes its columns. */
export function List({
  label,
  tree = false,
  columns,
  headers,
  status,
  children,
}: {
  label: string;
  /** Rows nested in rows (ListRow `level`). */
  tree?: boolean;
  columns: string | undefined;
  headers: readonly Header[];
  status: string | null;
  children: ReactNode;
}) {
  return (
    <div
      role={tree ? "treegrid" : "grid"}
      aria-label={label}
      className={styles.scroll}
    >
      <div role="rowgroup" className={styles.head}>
        <div role="row" className={cx(styles.row, columns)}>
          {headers.map((header) => {
            const { label, className } =
              typeof header === "string" ? { label: header } : header;
            return (
              <span key={label} role="columnheader" className={className}>
                {label}
              </span>
            );
          })}
          <span role="columnheader" />
        </div>
      </div>
      {status && <p className={styles.status}>{status}</p>}
      <div role="rowgroup" className={styles.body}>
        {children}
      </div>
    </div>
  );
}

/** A row of a List, ruled off the one above it; its cells are `children`. */
export function ListRow({
  columns,
  level,
  className,
  children,
}: {
  columns: string | undefined;
  /** In a tree: 1 for a top row. */
  level?: number | undefined;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div
      role="row"
      aria-level={level}
      className={cx(styles.row, styles.ruled, columns, className)}
    >
      {children}
    </div>
  );
}

/** An action at the end of a list's row, shown while the row is hovered. */
export function RowButton({
  label,
  title,
  onClick,
  children,
}: {
  /** The accessible name, when the text alone does not say which row. */
  label?: string | undefined;
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cx("ghost", styles.reveal)}
      aria-label={label}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A row's date. Italic for an entry edited under filters (it stays in
 * the list until the list is refreshed: lib/kept). */
export function DateCell({
  date,
  marked = false,
}: {
  date: string;
  marked?: boolean | undefined;
}) {
  return (
    <span
      role="gridcell"
      className={cx(styles.date, marked && styles.marked)}
      title={marked ? "Edited since filtering" : undefined}
    >
      {date}
    </span>
  );
}

/** The element that scrolls `element`, if not the page. */
function scrollerOf(element: Element) {
  for (let e = element.parentElement; e; e = e.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  }
  return null;
}

/** Loads a list's next page once its end (the element given `ref`, the
 * last in the scrolling list) comes near its view; `count`, the rows
 * loaded, checks again after each page, in case the end is still near. */
export function useLoadMore(
  {
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  }: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => Promise<unknown>;
  },
  count: number,
) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = end.current;
    if (!target || !hasNextPage || isFetchingNextPage) return;
    // Watched within the scrolling list: a page's own view would not see
    // it at the list's clipped edge.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void fetchNextPage();
      },
      { root: scrollerOf(target), rootMargin: "0px 0px 200px 0px" },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, count]);
  return end;
}
