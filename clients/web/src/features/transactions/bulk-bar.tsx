import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { AccountOptionsContext, AccountPicker } from "./account-picker";
import type { Transaction } from "./rows";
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

/** A button that turns into an account picker; Enter or a click on a
 * suggestion assigns what's in the box, Escape or leaving cancels. */
export function AssignAccount({
  onAssign,
}: {
  onAssign: (accountName: string) => void;
}) {
  const options = useContext(AccountOptionsContext);
  const [picking, setPicking] = useState(false);
  if (!picking) {
    return (
      <button
        type="button"
        onClick={() => {
          setPicking(true);
        }}
      >
        Assign account
      </button>
    );
  }
  const done = (value: string | null) => {
    setPicking(false);
    if (value) onAssign(value);
  };
  return (
    <AccountPicker
      aria-label="Account to assign"
      placeholder="Account for unassigned postings"
      className={styles.assign}
      options={options}
      autoFocus
      onPick={(input) => {
        done(input.value.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          done(e.currentTarget.value.trim());
        } else if (e.key === "Escape") {
          done(null);
        }
      }}
      onBlur={() => {
        setPicking(false);
      }}
    />
  );
}

const label = (t: Transaction) =>
  `${t.payee ?? "(no payee)"} · ${t.transaction_date}`;

/** Asks which of two transactions the merged one keeps (date and payee). */
export function MergeDialog({
  pair,
  onKeep,
  onClose,
}: {
  pair: [Transaction, Transaction];
  onKeep: (primary: Transaction, secondary: Transaction) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const [a, b] = pair;
  return (
    <dialog
      ref={ref}
      aria-labelledby="merge-title"
      className={styles.dialog}
      onClose={onClose}
    >
      <h2 id="merge-title">Merge 2 transactions</h2>
      <p className={styles.dialogText}>
        One transaction replaces both, with all their assigned postings. It
        keeps the date and payee of:
      </p>
      <form method="dialog" className={styles.mergeChoices}>
        {[
          [a, b],
          [b, a],
        ].map(([keep, other]) =>
          keep && other ? (
            <button
              key={keep.name}
              onClick={() => {
                onKeep(keep, other);
              }}
            >
              Keep {label(keep)}
            </button>
          ) : null,
        )}
        <button className="ghost">Cancel</button>
      </form>
    </dialog>
  );
}
