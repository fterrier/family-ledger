import { useEffect, useRef } from "react";
import styles from "./transactions.module.css";

const GROUPS: [title: string, shortcuts: [keys: string[], action: string][]][] =
  [
    [
      "In the journal",
      [
        [["↑", "↓", "←", "→"], "Move between cells"],
        [["Enter", "F2"], "Edit the cell"],
        [["Type"], "Replace the cell's value with what you type"],
        [["u"], "Jump to the next unassigned posting"],
        [["i"], "Jump to the next transaction or balance with issues"],
        [
          ["e"],
          "Edit the entry: a transaction's dates, amounts and postings, a balance or an attachment",
        ],
        [
          ["n"],
          "New transaction, balance or attachment, dated like the line under the cursor",
        ],
        [["s"], "Split off part of the posting (a new unassigned one)"],
        [["Space"], "Select or deselect the transaction"],
        [["Shift ↑", "Shift ↓"], "Extend the selection"],
        [["⌘ A", "Ctrl A"], "Select all loaded transactions"],
        [["Delete", "⌫"], "Delete the selected transactions (asks first)"],
        [["Esc"], "Clear the selection"],
        [["⌘ Z", "Ctrl Z"], "Undo the last save"],
        [["?"], "Show these shortcuts"],
      ],
    ],
    [
      "While editing",
      [
        [["↓", "↑"], "In an account: put a suggestion in the box"],
        [["Enter"], "Save what's in the box and move down"],
        [["Tab", "Shift Tab"], "Save and move to the next or previous cell"],
        [["Esc"], "Cancel (so does clicking elsewhere)"],
      ],
    ],
  ];

/** The keyboard reference, as a modal dialog (Escape closes it and focus
 * returns to where it was). */
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="shortcuts-title"
      className={styles.dialog}
      onClose={onClose}
    >
      <header className={styles.dialogHeader}>
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <form method="dialog">
          <button className="ghost" aria-label="Close">
            ×
          </button>
        </form>
      </header>
      {GROUPS.map(([title, shortcuts]) => (
        <section key={title}>
          <h3>{title}</h3>
          <dl className={styles.shortcuts}>
            {shortcuts.map(([keys, action]) => (
              <div key={action}>
                <dt>
                  {keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </dialog>
  );
}
