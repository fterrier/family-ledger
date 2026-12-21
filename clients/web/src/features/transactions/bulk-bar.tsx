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

export const describe = (t: Transaction) =>
  `${t.payee ?? "(no payee)"} · ${t.transaction_date}`;

/** A modal question: its buttons close it (Escape too), then `onClose`. */
function Dialog({
  title,
  text,
  onClose,
  children,
}: {
  title: string;
  text: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="bulk-dialog-title"
      className={styles.dialog}
      onClose={onClose}
    >
      <h2 id="bulk-dialog-title">{title}</h2>
      <p className={styles.dialogText}>{text}</p>
      <form method="dialog" className={styles.dialogChoices}>
        {children}
        <button className="ghost">Cancel</button>
      </form>
    </dialog>
  );
}

/** Asks which of two transactions the merged one keeps (date and payee). */
export function MergeDialog({
  pair: [a, b],
  onKeep,
  onClose,
}: {
  pair: [Transaction, Transaction];
  onKeep: (primary: Transaction, secondary: Transaction) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      title="Merge 2 transactions"
      text="One transaction replaces both, with all their assigned postings. It keeps the date and payee of:"
      onClose={onClose}
    >
      {(
        [
          [a, b],
          [b, a],
        ] as const
      ).map(([keep, other]) => (
        <button
          key={keep.name}
          className={styles.choice}
          onClick={() => {
            onKeep(keep, other);
          }}
        >
          Keep {describe(keep)}
        </button>
      ))}
    </Dialog>
  );
}

export function DeleteDialog({
  transactions,
  onDelete,
  onClose,
}: {
  transactions: Transaction[];
  onDelete: () => void;
  onClose: () => void;
}) {
  const [only] = transactions;
  const what =
    transactions.length === 1 && only
      ? describe(only)
      : `${String(transactions.length)} transactions`;
  return (
    <Dialog
      title={`Delete ${what}?`}
      text="This cannot be undone."
      onClose={onClose}
    >
      <button className={styles.danger} onClick={onDelete}>
        Delete {what}
      </button>
    </Dialog>
  );
}
