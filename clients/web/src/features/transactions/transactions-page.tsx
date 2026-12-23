import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "../../lib/api";
import { getDefaultCurrency } from "../../lib/preferences";
import {
  shownKinds,
  useAccounts,
  useAttachments,
  useBalanceAssertions,
  useDeleteTransaction,
  useDoctorIssues,
  useEntryWrites,
  useMergeTransactions,
  useSaveTransaction,
  useWriteTransaction,
  useSplitPosting,
  useTransactionsByName,
  useTransactionPages,
} from "./api";
import {
  type Cursor,
  type Field,
  fieldAt,
  findNext,
  type Move,
  moveCursor,
} from "./cursor";
import { AttachmentDialog } from "./attachment-dialog";
import { BalanceDialog } from "./balance-dialog";
import { TransactionDialog } from "./transaction-dialog";
import { type Account, accountOptionsFor, applyEdit, type Edit } from "./edit";
import { matchesFilters } from "./filter";
import {
  type Attachment,
  type BalanceAssertion,
  isTxRow,
  journalRows,
  type Row,
  type Transaction,
  type TxRow,
} from "./rows";
import { AccountOptionsContext } from "./account-picker";
import {
  AssignAccount,
  BulkBar,
  DeleteDialog,
  describe,
  MergeDialog,
} from "./bulk-bar";
import {
  EMPTY,
  extendTo,
  type Selection,
  selectAll,
  toggle,
} from "./selection";
import { ShortcutsDialog } from "./shortcuts";
import { FilterBar, useFilters } from "./filter-bar";
import {
  AttachmentLine,
  BalanceLine,
  cellId,
  type Editing,
  EXIT_MOVES,
  type Exit,
  JournalLine,
  SelectAll,
  toEdit,
  toSplitAmount,
} from "./journal-lines";
import styles from "./transactions.module.css";

/** The entry dialog: the entry as it was when opened (null for a new one)
 * and the date a new one starts on. */
type Opened =
  | { kind: "transaction"; entry: Transaction | null; date: string }
  | { kind: "balance"; entry: BalanceAssertion | null; date: string }
  | { kind: "attachment"; entry: Attachment | null; date: string };

/** What a new entry can be, as the dialog offers to switch. */
const ENTRY_KINDS = [
  ["transaction", "Transaction"],
  ["balance", "Balance"],
  ["attachment", "Attachment"],
] as const;

const NO_ACCOUNTS: Account[] = [];
const HEADER_HEIGHT = 36;
const LINE_HEIGHT = 30;

export function TransactionsPage() {
  const [filters, setFilters] = useFilters();
  const [editing, setEditing] = useState<Editing>(null);
  const [cursor, setCursor] = useState<Cursor>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  /** The last save, to undo: `revert` writes back the values from before
   * it, with the etag the save returned, so a change made elsewhere since is
   * reported, not overwritten. */
  const [undo, setUndo] = useState<{
    label: string;
    revert: () => void;
  } | null>(null);
  /** The posting whose split line is open. */
  const [splitting, setSplitting] = useState<{
    name: string;
    index: number;
  } | null>(null);
  const [selection, setSelection] = useState<Selection>(EMPTY);
  /** The bulk action asking for confirmation. */
  const [asking, setAsking] = useState<"merge" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const issuesView = Boolean(filters.issues);
  const issues = useDoctorIssues().data;
  // The issues view shows exactly what the doctor flagged, loaded by name.
  const flagged = useMemo(
    () =>
      [...(issues?.keys() ?? [])]
        .filter((name) => name.startsWith("transactions/"))
        .sort(),
    [issues],
  );
  const kinds = useMemo(() => shownKinds(filters.show), [filters.show]);
  const showTransactions = kinds.has("transactions");
  const pages = useTransactionPages(filters, !issuesView && showTransactions);
  const byName = useTransactionsByName(
    flagged,
    issuesView && !!issues && showTransactions,
  );
  const query = issuesView ? byName : pages;
  const accounts = useAccounts().data ?? NO_ACCOUNTS;
  const balances = useBalanceAssertions().data;
  const attachments = useAttachments().data;
  const save = useSaveTransaction(setError);
  // The dialog shows its own errors.
  const write = useWriteTransaction();
  const entries = useEntryWrites();
  const [opened, setOpened] = useState<Opened | null>(null);
  /** Edits the entry of a line. */
  const open = (row: Row) => {
    setOpened(
      row.kind === "balance"
        ? { kind: "balance", entry: row.assertion, date: "" }
        : row.kind === "attachment"
          ? { kind: "attachment", entry: row.attachment, date: "" }
          : { kind: "transaction", entry: row.transaction, date: "" },
    );
  };
  /** A new entry, a transaction to start with, dated like the line under
   * the cursor (or today). */
  const create = () => {
    setOpened({
      kind: "transaction",
      entry: null,
      date:
        cursorRow?.kind === "balance"
          ? cursorRow.assertion.assertion_date
          : cursorRow?.kind === "attachment"
            ? cursorRow.attachment.attachment_date
            : (cursorRow?.transaction.transaction_date ??
              new Date().toLocaleDateString("sv")),
    });
  };
  // A new entry can become another kind, on the same date.
  const kindsOfEntry =
    opened && !opened.entry
      ? ENTRY_KINDS.map(([kind, label]) => ({
          label,
          current: opened.kind === kind,
          open: () => {
            setOpened({ kind, entry: null, date: opened.date });
          },
        }))
      : undefined;
  const closeEntry = () => {
    setOpened(null);
    refocusGrid();
  };
  const splitMutation = useSplitPosting(setError);
  const merge = useMergeTransactions(setError);
  const remove = useDeleteTransaction();
  const hasNextPage = !issuesView && pages.hasNextPage;
  const { isFetchingNextPage, fetchNextPage } = pages;
  // Hidden transactions are not loaded at all.
  const loaded = !showTransactions || query.isSuccess;
  const transactions = useMemo(() => {
    if (!showTransactions) return [];
    const loaded = query.data?.pages.flatMap((p) => p.transactions) ?? [];
    return issuesView
      ? loaded.filter((t) => matchesFilters(t, filters))
      : loaded;
  }, [query.data, issuesView, filters, showTransactions]);
  // New entries' currency: the one chosen in the settings, else the
  // newest transaction's.
  const symbol =
    getDefaultCurrency() ?? transactions[0]?.postings[0]?.units.symbol ?? "CHF";
  const accountNames = useMemo(
    () => new Map(accounts.map((a) => [a.name, a.account_name])),
    [accounts],
  );
  const order = useMemo(() => transactions.map((t) => t.name), [transactions]);
  // A balance's or attachment's account; a new one's is the account
  // filtered on, if any.
  const entryAccount =
    opened && opened.kind !== "transaction"
      ? opened.entry
        ? (accountNames.get(opened.entry.account) ?? "")
        : (filters.account_name ?? "")
      : "";
  // A filter change clears the selection: hidden transactions never stay
  // selected for a bulk action.
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    setSelection(EMPTY);
  }, [filterKey]);
  const select = (name: string, range: boolean) => {
    setSelection((s) => (range ? extendTo(s, order, name) : toggle(s, name)));
  };
  // The API cannot filter balance assertions and attachments yet, so the
  // filters apply here. Neither has unassigned postings, nor (attachments) a
  // currency: those filters hide them.
  const shownDated = useMemo(() => {
    const { from_date, to_date, account_name, currency, unassigned } = filters;
    const matches = (
      name: string,
      date: string,
      account: string,
      symbol: string | null,
    ) => {
      const accountName = accountNames.get(account) ?? "";
      return (
        !unassigned &&
        (!from_date || date >= from_date) &&
        (!to_date || date <= to_date) &&
        (!account_name ||
          accountName === account_name ||
          accountName.startsWith(`${account_name}:`)) &&
        (!currency || symbol === currency) &&
        (!issuesView || issues?.has(name) === true)
      );
    };
    return {
      balances: kinds.has("balances")
        ? (balances ?? []).filter((b) =>
            matches(b.name, b.assertion_date, b.account, b.amount.symbol),
          )
        : [],
      attachments: kinds.has("attachments")
        ? (attachments ?? []).filter((a) =>
            matches(a.name, a.attachment_date, a.account, null),
          )
        : [],
    };
  }, [balances, attachments, accountNames, filters, issuesView, issues, kinds]);
  const rows = useMemo(
    () =>
      journalRows(transactions, splitting, {
        ...shownDated,
        complete: loaded && !hasNextPage,
      }),
    [transactions, splitting, shownDated, loaded, hasNextPage],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) =>
      rows[i]?.kind === "transaction" ||
      rows[i]?.kind === "balance" ||
      rows[i]?.kind === "attachment"
        ? HEADER_HEIGHT
        : LINE_HEIGHT,
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 12,
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? 0;

  // Prefetch the next page well before the user reaches the end.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && lastIndex >= rows.length - 100) {
      void fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, lastIndex, rows.length]);

  // Only transaction lines are edited in the journal.
  const editingRow = editing && rows.find((r) => r.key === editing.key);
  const pickingDate = isTxRow(editingRow)
    ? editingRow.transaction.transaction_date
    : undefined;

  // Accounts used in the latest transactions rank higher in the picker.
  const recent = useMemo(() => {
    const seen = new Set<string>();
    for (const t of transactions.slice(0, 200)) {
      for (const p of t.postings) if (p.account_name) seen.add(p.account_name);
      if (seen.size >= 30) break;
    }
    return [...seen];
  }, [transactions]);
  const accountOptions = useMemo(
    () => accountOptionsFor(accounts, pickingDate, recent),
    [accounts, pickingDate, recent],
  );

  const apply = (row: TxRow, edit: Edit) => {
    setError(null);
    const before = row.transaction;
    const next = applyEdit(before, edit);
    save.mutate(next, {
      onSuccess: (saved) => {
        setUndo({
          label: saved.payee ?? "transaction",
          revert: () => {
            save.mutate({
              transaction: { ...before, etag: saved.etag },
              mask: next.mask,
            });
          },
        });
      },
    });
  };

  const undoLast = () => {
    if (!undo) return;
    setUndo(null);
    setError(null);
    undo.revert();
  };

  /** Moves the keyboard cursor and scrolls its row into view. */
  const goTo = (next: Cursor) => {
    setCursor(next);
    const index = next ? rows.findIndex((r) => r.key === next.key) : -1;
    if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" });
  };

  /** Gives the keyboard back to the grid when an edit left focus nowhere. */
  const refocusGrid = () => {
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        scrollRef.current?.focus({ preventScroll: true });
      }
    });
  };

  const finishEdit = (
    row: TxRow,
    field: Field,
    value: string | null,
    exit: Exit,
  ) => {
    setEditing(null);
    const move = EXIT_MOVES[exit];
    if (move) goTo(moveCursor(rows, cursor, move));
    refocusGrid();
    if (value === null) return;
    const edit = toEdit(row, field, value, accounts);
    if (typeof edit === "string") setError(edit);
    else if (edit) apply(row, edit);
  };

  const cursorRow = cursor && rows.find((r) => r.key === cursor.key);
  const startEditing = (seed?: string) => {
    const field = fieldAt(cursorRow ?? undefined, cursor?.column ?? 0);
    if (cursor && field && isTxRow(cursorRow)) {
      setEditing({ key: cursor.key, field, ...(seed && { seed }) });
    }
  };

  const ARROWS: Record<string, Move> = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
  };
  const onGridKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      e.key.toLowerCase() === "z"
    ) {
      e.preventDefault();
      undoLast();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSelection(selectAll(order));
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrow = ARROWS[e.key];
    let handled = true;
    if (e.shiftKey && (arrow === "up" || arrow === "down")) {
      // Extends the selection from the transaction under the cursor.
      const next = moveCursor(rows, cursor, arrow);
      const from = isTxRow(cursorRow) && cursorRow.transaction.name;
      const to = rows.find((r) => r.key === next?.key);
      if (isTxRow(to)) {
        setSelection((s) => {
          const anchored = s.anchor || !from ? s : toggle(s, from);
          return extendTo(anchored, order, to.transaction.name);
        });
      }
      goTo(next);
    } else if (arrow) {
      goTo(moveCursor(rows, cursor, arrow));
    } else if (e.key === "Tab") {
      const next = moveCursor(rows, cursor, e.shiftKey ? "prev" : "next");
      // At either end, Tab leaves the grid as usual.
      if (next?.key === cursor?.key && next?.column === cursor?.column) return;
      goTo(next);
    } else if (e.key === "Enter" || e.key === "F2") {
      startEditing();
    } else if (e.key === "u") {
      goTo(
        findNext(
          rows,
          cursor,
          (r) => r.kind === "posting" && !r.posting.account,
        ) ?? cursor,
      );
    } else if (e.key === "i") {
      goTo(
        findNext(
          rows,
          cursor,
          (r) =>
            (r.kind === "transaction" &&
              issues?.has(r.transaction.name) === true) ||
            (r.kind === "balance" && issues?.has(r.assertion.name) === true) ||
            (r.kind === "attachment" &&
              issues?.has(r.attachment.name) === true),
        ) ?? cursor,
      );
    } else if (e.key === "e") {
      if (cursorRow) open(cursorRow);
    } else if (e.key === "n") {
      create();
    } else if (e.key === "s") {
      if (cursorRow?.kind === "posting") {
        setSplitting({
          name: cursorRow.transaction.name,
          index: cursorRow.index,
        });
      }
    } else if (e.key === " ") {
      if (isTxRow(cursorRow)) {
        select(cursorRow.transaction.name, false);
      }
    } else if (
      (e.key === "Delete" || e.key === "Backspace") &&
      selection.names.size > 0
    ) {
      setAsking("delete");
    } else if (e.key === "Escape" && selection.names.size > 0) {
      setSelection(EMPTY);
    } else if (e.key === "?") {
      setShowShortcuts(true);
    } else if (e.key.length === 1) {
      startEditing(e.key);
    } else {
      handled = false;
    }
    if (handled) e.preventDefault();
  };

  const selected = transactions.filter((t) => selection.names.has(t.name));

  /** Assigns the account to the one unassigned posting of each selected
   * transaction. Those with several are skipped: which one is meant is for
   * the user to say. Skipped and failed ones stay selected. */
  const assignAccount = async (accountName: string) => {
    setError(null);
    const account = accounts.find((a) => a.account_name === accountName);
    if (!account) {
      setError(`Unknown account: ${accountName}`);
      return;
    }
    const unassigned = (t: Transaction) =>
      t.postings.filter((p) => !p.account).length;
    const skipped = selected.filter((t) => unassigned(t) > 1);
    const targets = selected.filter((t) => unassigned(t) === 1);
    const results = await Promise.allSettled(
      targets.map((t) =>
        save.mutateAsync(
          applyEdit(t, {
            kind: "account",
            postingIndex: t.postings.findIndex((p) => !p.account),
            account,
          }),
        ),
      ),
    );
    const failed = results.flatMap((result, i) =>
      result.status === "rejected" && targets[i]
        ? [[targets[i], errorMessage(result.reason)] as const]
        : [],
    );
    setSelection({
      names: new Set(
        [...skipped, ...failed.map(([t]) => t)].map((t) => t.name),
      ),
      anchor: null,
    });
    const payee = (t: Transaction) => t.payee ?? t.transaction_date;
    const report = [
      ...failed.map(([t, message]) => `Could not save ${payee(t)}: ${message}`),
      ...(skipped.length > 0
        ? [
            `Skipped ${skipped.map(payee).join(", ")}: more than one unassigned posting.`,
          ]
        : []),
    ];
    if (report.length > 0) setError(report.join(" "));
  };

  /** Deletes the selected transactions; failed ones stay selected. */
  const deleteSelected = async () => {
    setError(null);
    const targets = selected;
    const results = await Promise.allSettled(
      targets.map((t) => remove.mutateAsync(t)),
    );
    const failed = results.flatMap((result, i) =>
      result.status === "rejected" && targets[i]
        ? [[targets[i], errorMessage(result.reason)] as const]
        : [],
    );
    setSelection({ names: new Set(failed.map(([t]) => t.name)), anchor: null });
    if (failed.length > 0) {
      setError(
        failed
          .map(([t, message]) => `Could not delete ${describe(t)}: ${message}`)
          .join(" "),
      );
    }
  };

  /** Splits a posting (or, without an amount, unsplits it) on the server.
   * After a split the cursor goes to the new unassigned posting, ready to
   * categorize. Undo writes the postings from before back. */
  const runSplit = (
    transaction: Transaction,
    postingIndex: number,
    amount?: string,
  ) => {
    setError(null);
    splitMutation.mutate(
      { transaction, postingIndex, ...(amount !== undefined && { amount }) },
      {
        onSuccess: (saved) => {
          if (amount !== undefined) {
            goTo({
              key: `${saved.name}#${String(postingIndex + 1)}`,
              column: 0,
            });
          }
          refocusGrid();
          setUndo({
            label: saved.payee ?? "transaction",
            revert: () => {
              save.mutate({
                transaction: { ...transaction, etag: saved.etag },
                mask: "postings",
              });
            },
          });
        },
      },
    );
  };

  return (
    <AccountOptionsContext value={accountOptions}>
      <section className={styles.page}>
        <header className={styles.pageHeader}>
          <h1>Transactions</h1>
          {showTransactions && query.isSuccess && (
            <span className={styles.count}>
              {transactions.length}
              {hasNextPage ? "+" : ""}{" "}
              {transactions.length === 1 && !hasNextPage
                ? "transaction"
                : "transactions"}
            </span>
          )}
          <button
            type="button"
            className={`primary ${styles.newButton ?? ""}`}
            title="New transaction, balance or attachment (n)"
            onClick={create}
          >
            New
          </button>
          <button
            type="button"
            className={`ghost ${styles.shortcutsButton ?? ""}`}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => {
              setShowShortcuts(true);
            }}
          >
            <kbd>?</kbd> Shortcuts
          </button>
        </header>
        {editing ? (
          <div
            className={`${styles.toast ?? ""} ${selection.names.size > 0 ? (styles.raised ?? "") : ""}`}
          >
            Enter to save · Esc to cancel
          </div>
        ) : (
          undo && (
            <div
              role="status"
              className={`${styles.toast ?? ""} ${selection.names.size > 0 ? (styles.raised ?? "") : ""}`}
            >
              Saved {undo.label}.
              <button
                type="button"
                className={`ghost ${styles.undo ?? ""}`}
                onClick={undoLast}
              >
                Undo
              </button>
            </div>
          )
        )}
        {opened?.kind === "transaction" && (
          <TransactionDialog
            entry={opened.entry}
            date={opened.date}
            symbol={symbol}
            kinds={kindsOfEntry}
            known={transactions}
            accounts={accounts}
            recent={recent}
            onSave={async (body, mask) => {
              setError(null);
              const before = opened.entry;
              const saved = await write.mutateAsync({
                body,
                ...(before && {
                  update: { name: before.name, etag: before.etag, mask },
                }),
              });
              setCursor({ key: saved.name, column: 0 });
              setUndo({
                label: saved.payee ?? "transaction",
                revert: () => {
                  if (before) {
                    save.mutate({
                      transaction: { ...before, etag: saved.etag },
                      mask,
                    });
                  } else {
                    remove.mutate(saved, {
                      onError: (e) => {
                        setError(`Could not undo: ${errorMessage(e)}`);
                      },
                    });
                  }
                },
              });
            }}
            onDelete={async () => {
              setError(null);
              if (opened.entry) await remove.mutateAsync(opened.entry);
            }}
            onClose={closeEntry}
          />
        )}
        {opened?.kind === "balance" && (
          <BalanceDialog
            entry={opened.entry}
            accountName={entryAccount}
            issue={
              opened.entry ? issues?.get(opened.entry.name)?.[0] : undefined
            }
            checked={issues !== undefined}
            date={opened.date}
            symbol={symbol}
            accounts={accounts}
            recent={recent}
            kinds={kindsOfEntry}
            onSave={async (body) => {
              setError(null);
              const saved = await entries.saveBalance(opened.entry, body);
              setCursor({ key: saved.name, column: 0 });
            }}
            onDelete={async () => {
              if (opened.entry) await entries.deleteBalance(opened.entry);
            }}
            onClose={closeEntry}
          />
        )}
        {opened?.kind === "attachment" && (
          <AttachmentDialog
            entry={opened.entry}
            accountName={entryAccount}
            date={opened.date}
            accounts={accounts}
            recent={recent}
            kinds={kindsOfEntry}
            onSave={async (stored, body) => {
              setError(null);
              const saved = await entries.saveAttachment(stored, body);
              setCursor({ key: saved.name, column: 0 });
              return saved;
            }}
            onUpload={(stored, file) => entries.upload(stored, file)}
            onDelete={async () => {
              if (opened.entry) await entries.deleteAttachment(opened.entry);
            }}
            onClose={closeEntry}
          />
        )}
        {showShortcuts && (
          <ShortcutsDialog
            onClose={() => {
              setShowShortcuts(false);
            }}
          />
        )}
        <FilterBar
          filters={filters}
          setFilters={setFilters}
          issueCount={issues?.size}
        />
        {selection.names.size > 0 && (
          <BulkBar
            count={selection.names.size}
            onClear={() => {
              setSelection(EMPTY);
            }}
          >
            <AssignAccount
              onAssign={(accountName) => {
                void assignAccount(accountName);
              }}
            />
            {selected.length === 2 && (
              <button
                type="button"
                onClick={() => {
                  setAsking("merge");
                }}
              >
                Merge
              </button>
            )}
            <button
              type="button"
              className={styles.danger}
              onClick={() => {
                setAsking("delete");
              }}
            >
              Delete
            </button>
          </BulkBar>
        )}
        {asking === "delete" && selected.length > 0 && (
          <DeleteDialog
            transactions={selected}
            onDelete={() => {
              void deleteSelected();
            }}
            onClose={() => {
              setAsking(null);
            }}
          />
        )}
        {asking === "merge" && selected[0] && selected[1] && (
          <MergeDialog
            pair={[selected[0], selected[1]]}
            onKeep={(primary, secondary) => {
              setError(null);
              merge.mutate(
                { primary, secondary },
                {
                  onSuccess: () => {
                    setSelection(EMPTY);
                  },
                },
              );
            }}
            onClose={() => {
              setAsking(null);
            }}
          />
        )}
        {(error ?? query.isError) && (
          <div className="banner">
            <span role="alert">{error ?? "Could not load transactions."}</span>
            {error && (
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  setError(null);
                }}
              >
                Dismiss
              </button>
            )}
          </div>
        )}
        <div className={styles.card}>
          <div
            ref={scrollRef}
            role="grid"
            aria-label="Transactions"
            aria-activedescendant={
              cursor && fieldAt(cursorRow ?? undefined, cursor.column)
                ? cellId(
                    cursor.key,
                    fieldAt(cursorRow ?? undefined, cursor.column) ?? "payee",
                  )
                : undefined
            }
            tabIndex={0}
            className={`${styles.grid ?? ""} ${selection.names.size > 0 ? (styles.selecting ?? "") : ""}`}
            onKeyDown={onGridKey}
          >
            <div role="rowgroup" className={styles.head}>
              <div role="row" className={styles.row}>
                <span role="columnheader" className={styles.check}>
                  <SelectAll
                    selected={selection.names.size}
                    total={order.length}
                    onChange={(all) => {
                      setSelection(all ? selectAll(order) : EMPTY);
                    }}
                  />
                </span>
                <span role="columnheader">Date</span>
                <span role="columnheader">Description / Account</span>
                <span role="columnheader" className={styles.amount}>
                  Amount
                </span>
                <span role="columnheader">Cost / Price</span>
                <span role="columnheader" />
              </div>
            </div>
            {showTransactions && query.isPending && (
              <p className={styles.status}>Loading transactions…</p>
            )}
            {loaded && rows.length === 0 && (
              <p className={styles.status}>
                {issuesView
                  ? "No issues match these filters."
                  : showTransactions
                    ? "No transactions match these filters."
                    : "Nothing matches these filters."}
              </p>
            )}
            <div
              role="rowgroup"
              className={styles.body}
              style={{ height: virtualizer.getTotalSize() }}
            >
              {items.map((item) => {
                const row = rows[item.index];
                if (row?.kind === "attachment") {
                  return (
                    <AttachmentLine
                      key={row.key}
                      rowKey={row.key}
                      active={
                        cursor?.key === row.key
                          ? fieldAt(row, cursor.column)
                          : null
                      }
                      onFocus={() => {
                        setCursor({ key: row.key, column: 0 });
                      }}
                      attachment={row.attachment}
                      accountName={
                        accountNames.get(row.attachment.account) ??
                        row.attachment.account
                      }
                      issue={issues?.get(row.attachment.name)?.[0]}
                      top={item.start}
                      onOpen={() => {
                        open(row);
                      }}
                    />
                  );
                }
                if (row?.kind === "balance") {
                  return (
                    <BalanceLine
                      key={row.key}
                      rowKey={row.key}
                      active={
                        cursor?.key === row.key
                          ? fieldAt(row, cursor.column)
                          : null
                      }
                      onFocus={(field) => {
                        setCursor({
                          key: row.key,
                          column: field === "amount" ? 1 : 0,
                        });
                      }}
                      assertion={row.assertion}
                      accountName={
                        accountNames.get(row.assertion.account) ??
                        row.assertion.account
                      }
                      issue={issues?.get(row.assertion.name)?.[0]}
                      top={item.start}
                      onOpen={() => {
                        open(row);
                      }}
                    />
                  );
                }
                return (
                  row && (
                    <JournalLine
                      key={row.key}
                      row={row}
                      top={item.start}
                      issues={issues?.get(row.transaction.name)}
                      editing={editing?.key === row.key ? editing : null}
                      active={
                        cursor?.key === row.key
                          ? fieldAt(row, cursor.column)
                          : null
                      }
                      onEdit={(field) => {
                        setCursor({
                          key: row.key,
                          column: fieldAt(row, 1) === field ? 1 : 0,
                        });
                        setEditing({ key: row.key, field });
                      }}
                      onDone={(field, value, exit) => {
                        finishEdit(row, field, value, exit);
                      }}
                      onSplit={() => {
                        if (row.kind === "posting") {
                          setSplitting({
                            name: row.transaction.name,
                            index: row.index,
                          });
                        }
                      }}
                      onUnsplit={() => {
                        if (row.kind === "posting") {
                          runSplit(row.transaction, row.index);
                        }
                      }}
                      onOpen={() => {
                        open(row);
                      }}
                      onInsert={() => {
                        setOpened({
                          kind: "transaction",
                          entry: null,
                          date: row.transaction.transaction_date,
                        });
                      }}
                      onSplitOff={(value) => {
                        if (row.kind !== "split") return;
                        const amount = toSplitAmount(row.posting, value);
                        if (amount instanceof Error) {
                          setError(amount.message);
                          return;
                        }
                        setSplitting(null);
                        runSplit(row.transaction, row.index, amount);
                      }}
                      onCancelSplit={() => {
                        setSplitting(null);
                        refocusGrid();
                      }}
                      selected={selection.names.has(row.transaction.name)}
                      onSelect={(range) => {
                        select(row.transaction.name, range);
                      }}
                    />
                  )
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </AccountOptionsContext>
  );
}
