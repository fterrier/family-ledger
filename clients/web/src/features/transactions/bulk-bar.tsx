import type { ReactNode } from "react";
import styles from "./transactions.module.css";

/** The actions on the selected transactions, shown while any are selected. */
export function BulkBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear: () => void;
  children?: ReactNode;
}) {
  return (
    <div role="toolbar" aria-label="Selection" className={styles.bulkBar}>
      <span className={styles.bulkCount}>{count} selected</span>
      {children}
      <button
        type="button"
        className={`ghost ${styles.clear ?? ""}`}
        onClick={onClear}
      >
        Clear
      </button>
    </div>
  );
}
