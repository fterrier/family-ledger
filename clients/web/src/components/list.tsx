import type { ReactNode } from "react";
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

/** A row's date. Italic for an entry written here that no longer matches
 * the filters (kept until the list is refreshed). */
export function DateCell({
  date,
  kept = false,
}: {
  date: string;
  kept?: boolean | undefined;
}) {
  return (
    <span
      role="gridcell"
      className={cx(styles.date, kept && styles.kept)}
      title={kept ? "Edited: no longer matches the filters" : undefined}
    >
      {date}
    </span>
  );
}
