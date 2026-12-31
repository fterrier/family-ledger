import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import list from "../../components/list.module.css";
import { Card, Page } from "../../components/page";
import { errorMessage } from "../../lib/api";
import { cx } from "../../lib/cx";
import { countLoaded } from "../../lib/format";
import {
  type Account,
  useAccounts,
  useDoctorIssues,
  findAccount,
} from "../../lib/ledger";
import { useKept, withKept } from "../../lib/kept";
import { getDefaultCurrency } from "../../lib/preferences";
import { AccountOptionsContext } from "./entry-fields";
import {
  useAttachments,
  useBalanceAssertions,
  useDeleteTransaction,
  useMergeTransactions,
  useSaveTransaction,
  useSplitPosting,
  useTransactionsByName,
  useTransactionPages,
} from "./api";
import { AssignAccount, BulkBar, DeleteDialog, MergeDialog } from "./bulk-bar";
import {
  accountOptionsFor,
  applyEdit,
  type Edit,
  type Field,
  toEdit,
  toSplitAmount,
} from "./edit";
import { EntryDialog, type Opened } from "./entry-dialog";
import { matchesFilters, shownKinds } from "./filter";
import { FilterBar, useFilters } from "./filter-bar";
import {
  AttachmentLine,
  BalanceLine,
  type Editing,
  JournalLine,
  SelectAll,
} from "./journal-lines";
import {
  isTxRow,
  describe,
  entryOf,
  journalRows,
  type Row,
  type Transaction,
  type TxRow,
} from "./rows";
import {
  EMPTY,
  extendTo,
  type Selection,
  selectAll,
  toggle,
} from "./selection";
import styles from "./transactions.module.css";

const NO_ACCOUNTS: Account[] = [];
const HEADER_HEIGHT = 36;
const LINE_HEIGHT = 30;

export function TransactionsPage() {
  const [filters, setFilters] = useFilters();
  const [editing, setEditing] = useState<Editing>(null);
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
  const [opened, setOpened] = useState<Opened | null>(null);
  /** Edits the entry of a line. */
  const open = (row: Row) => {
    setOpened(entryOf(row));
  };
  /** A new entry on `date`, a transaction to start with. */
  const create = (date: string) => {
    setOpened({ kind: "transaction", entry: null, date });
  };
  const splitMutation = useSplitPosting(setError);
  const merge = useMergeTransactions(setError);
  const remove = useDeleteTransaction();
  // More pages only for the transactions shown, and not in the issues view
  // (loaded by name): hidden transactions are neither loaded nor awaited.
  const hasNextPage = showTransactions && !issuesView && pages.hasNextPage;
  const { isFetchingNextPage, fetchNextPage } = pages;
  // Hidden transactions are not loaded at all.
  const loaded = !showTransactions || query.isSuccess;
  // What was written here stays, marked once the filters no longer match
  // it, until refreshed (lib/kept).
  const kept = useKept(JSON.stringify(filters));
  const fetched = useMemo(() => {
    if (!showTransactions) return [];
    const loaded = query.data?.pages.flatMap((p) => p.transactions) ?? [];
    return issuesView
      ? loaded.filter((t) => matchesFilters(t, filters))
      : loaded;
  }, [query.data, issuesView, filters, showTransactions]);
  const withTransactions = useMemo(
    () =>
      withKept(
        fetched,
        showTransactions ? kept.of<Transaction>("transactions") : [],
        (t) => t.transaction_date,
        // The issues view loads all it shows at once.
        issuesView || !hasNextPage,
      ),
    [fetched, kept, showTransactions, issuesView, hasNextPage],
  );
  const transactions = withTransactions.entries;
  // New entries' currency, if one is chosen in the settings.
  const symbol = getDefaultCurrency() ?? "";
  const accountNames = useMemo(
    () => new Map(accounts.map((a) => [a.name, a.account_name])),
    [accounts],
  );
  /** An account's name, from its resource name. */
  const accountName = (name: string) => accountNames.get(name) ?? name;
  const order = useMemo(() => transactions.map((t) => t.name), [transactions]);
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
  // filters apply here. Neither has unassigned postings or a last import
  // (the server tells only transactions apart), nor (attachments) a
  // currency: those filters hide them.
  const shownDated = useMemo(() => {
    const {
      from_date,
      to_date,
      account_name,
      currency,
      unassigned,
      last_import,
    } = filters;
    const matches = (
      name: string,
      date: string,
      account: string,
      symbol: string | null,
    ) => {
      const accountName = accountNames.get(account) ?? "";
      return (
        !unassigned &&
        !last_import &&
        (!from_date || date >= from_date) &&
        (!to_date || date <= to_date) &&
        (!account_name ||
          accountName === account_name ||
          accountName.startsWith(`${account_name}:`)) &&
        (!currency || symbol === currency) &&
        (!issuesView || issues?.has(name) === true)
      );
    };
    // Both are loaded whole: a kept one is shown as it is now.
    const shownBalances = withKept(
      (balances ?? []).filter((b) =>
        matches(b.name, b.assertion_date, b.account, b.amount.symbol),
      ),
      (balances ?? []).filter((b) => kept.has(b.name)),
      (b) => b.assertion_date,
      true,
    );
    const shownAttachments = withKept(
      (attachments ?? []).filter((a) =>
        matches(a.name, a.attachment_date, a.account, null),
      ),
      (attachments ?? []).filter((a) => kept.has(a.name)),
      (a) => a.attachment_date,
      true,
    );
    return {
      balances: kinds.has("balances") ? shownBalances : null,
      attachments: kinds.has("attachments") ? shownAttachments : null,
    };
  }, [
    balances,
    attachments,
    accountNames,
    filters,
    issuesView,
    issues,
    kinds,
    kept,
  ]);
  /** The kept entries the filters no longer match. */
  const stale = new Set([
    ...withTransactions.stale,
    ...(shownDated.balances?.stale ?? []),
    ...(shownDated.attachments?.stale ?? []),
  ]);
  const rows = useMemo(
    () =>
      journalRows([...transactions], splitting, {
        balances: [...(shownDated.balances?.entries ?? [])],
        attachments: [...(shownDated.attachments?.entries ?? [])],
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

  const accountOptions = useMemo(
    () => accountOptionsFor(accounts, pickingDate),
    [accounts, pickingDate],
  );

  /** Offers to undo a save: writes the fields in `mask` back as they were
   * `before`, against the version the save made; a new transaction
   * (nothing before) is deleted again. */
  const offerUndo = (
    before: Transaction | null,
    saved: Transaction,
    mask: string,
  ) => {
    setUndo({
      label: describe(saved),
      revert: () => {
        if (before) {
          save.mutate({ transaction: { ...before, etag: saved.etag }, mask });
          return;
        }
        remove.mutate(saved, {
          onError: (e) => {
            setError(`Could not undo: ${errorMessage(e)}`);
          },
        });
      },
    });
  };

  const apply = (row: TxRow, edit: Edit) => {
    setError(null);
    const next = applyEdit(row.transaction, edit);
    save.mutate(next, {
      onSuccess: (saved) => {
        offerUndo(row.transaction, saved, next.mask);
      },
    });
  };

  const undoLast = () => {
    if (!undo) return;
    setUndo(null);
    setError(null);
    undo.revert();
  };

  /** Opens the line asking how much to split off a posting. */
  const askSplit = (row: Row) => {
    if (row.kind === "posting") {
      setSplitting({ name: row.transaction.name, index: row.index });
    }
  };

  const finishEdit = (row: TxRow, field: Field, value: string | null) => {
    setEditing(null);
    if (value === null) return;
    const edit = toEdit(row, field, value, accounts);
    if (edit instanceof Error) setError(edit.message);
    else if (edit) apply(row, edit);
  };

  const selected = transactions.filter((t) => selection.names.has(t.name));

  /** Runs `action` on each transaction. The failed ones, and those in
   * `keep`, stay selected; what failed is reported. */
  const onEach = async (
    targets: Transaction[],
    verb: string,
    action: (t: Transaction) => Promise<unknown>,
    keep: Transaction[] = [],
  ) => {
    const results = await Promise.allSettled(targets.map(action));
    const failed = targets.filter((_, i) => results[i]?.status === "rejected");
    setSelection({
      names: new Set([...keep, ...failed].map((t) => t.name)),
      anchor: null,
    });
    return results.flatMap((result, i) =>
      result.status === "rejected" && targets[i]
        ? [
            `Could not ${verb} ${describe(targets[i])}: ${errorMessage(result.reason)}`,
          ]
        : [],
    );
  };
  const report = (messages: string[]) => {
    if (messages.length > 0) setError(messages.join(" "));
  };

  /** Assigns the account to the one unassigned posting of each selected
   * transaction. Those with several are skipped: which one is meant is for
   * the user to say. Skipped and failed ones stay selected. */
  const assignAccount = async (accountName: string) => {
    setError(null);
    const account = findAccount(accounts, accountName);
    if (account instanceof Error) {
      setError(account.message);
      return;
    }
    const unassigned = (t: Transaction) =>
      t.postings.filter((p) => !p.account).length;
    const skipped = selected.filter((t) => unassigned(t) > 1);
    const failed = await onEach(
      selected.filter((t) => unassigned(t) === 1),
      "save",
      (t) =>
        save.mutateAsync(
          applyEdit(t, {
            kind: "account",
            postingIndex: t.postings.findIndex((p) => !p.account),
            account,
          }),
        ),
      skipped,
    );
    report([
      ...failed,
      ...(skipped.length > 0
        ? [
            `Skipped ${skipped.map(describe).join(", ")}: more than one unassigned posting.`,
          ]
        : []),
    ]);
  };

  /** Deletes the selected transactions; failed ones stay selected. */
  const deleteSelected = async () => {
    setError(null);
    report(await onEach(selected, "delete", (t) => remove.mutateAsync(t)));
  };

  /** Splits a posting (or, without an amount, unsplits it) on the server.
   * Undo writes the postings from before back. */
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
          offerUndo(transaction, saved, "postings");
        },
      },
    );
  };

  return (
    <AccountOptionsContext value={accountOptions}>
      <Page
        title="Ledger"
        count={
          showTransactions &&
          query.isSuccess &&
          countLoaded(transactions.length, hasNextPage, "transaction")
        }
        actions={
          <button
            type="button"
            className="primary"
            title="New transaction, balance or attachment"
            onClick={() => {
              create(new Date().toLocaleDateString("sv"));
            }}
          >
            New
          </button>
        }
      >
        {editing ? (
          <div
            className={cx(
              styles.toast,
              selection.names.size > 0 && styles.raised,
            )}
          >
            Enter to save · Esc to cancel
          </div>
        ) : (
          undo && (
            <div
              role="status"
              className={cx(
                styles.toast,
                selection.names.size > 0 && styles.raised,
              )}
            >
              Saved {undo.label}.
              <button
                type="button"
                className={cx("ghost", styles.undo)}
                onClick={undoLast}
              >
                Undo
              </button>
            </div>
          )
        )}
        {opened && (
          <EntryDialog
            opened={opened}
            onSwitch={setOpened}
            onClose={() => {
              setOpened(null);
            }}
            onDone={() => {
              setError(null);
            }}
            offerUndo={offerUndo}
            symbol={symbol}
            known={transactions}
            accounts={accounts}
            issues={issues}
            filterAccount={filters.account_name ?? ""}
          />
        )}
        <FilterBar
          filters={filters}
          setFilters={setFilters}
          issueCount={issues?.size}
          kept={stale.size}
          onRefresh={kept.refresh}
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
              className={styles.delete}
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
        <Card>
          <div
            ref={scrollRef}
            role="grid"
            aria-label="Transactions"
            className={cx(
              list.scroll,
              selection.names.size > 0 && styles.selecting,
            )}
          >
            <div role="rowgroup" className={list.head}>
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
                <span role="columnheader">Details</span>
                <span role="columnheader" />
              </div>
            </div>
            {showTransactions && query.isPending && (
              <p className={list.status}>Loading transactions…</p>
            )}
            {loaded && rows.length === 0 && (
              <p className={list.status}>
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
                if (!row) return null;
                const entry = entryOf(row);
                const issue = issues?.get(entry.entry.name);
                const line = {
                  key: row.key,
                  kept: stale.has(entry.entry.name),
                  top: item.start,
                  onOpen: () => {
                    open(row);
                  },
                };
                if (entry.kind === "attachment") {
                  return (
                    <AttachmentLine
                      {...line}
                      attachment={entry.entry}
                      accountName={accountName(entry.entry.account)}
                      failed={Boolean(issue)}
                    />
                  );
                }
                if (entry.kind === "balance") {
                  return (
                    <BalanceLine
                      {...line}
                      assertion={entry.entry}
                      accountName={accountName(entry.entry.account)}
                      issue={issue?.[0]}
                    />
                  );
                }
                if (!isTxRow(row)) return null;
                return (
                  <JournalLine
                    key={row.key}
                    row={row}
                    kept={stale.has(row.transaction.name)}
                    top={item.start}
                    issues={issue}
                    editing={editing?.key === row.key ? editing : null}
                    onEdit={(field) => {
                      setEditing({ key: row.key, field });
                    }}
                    onDone={(field, value) => {
                      finishEdit(row, field, value);
                    }}
                    onSplit={() => {
                      askSplit(row);
                    }}
                    onUnsplit={() => {
                      if (row.kind === "posting") {
                        runSplit(row.transaction, row.index);
                      }
                    }}
                    onOpen={line.onOpen}
                    onInsert={() => {
                      create(row.transaction.transaction_date);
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
                    }}
                    selected={selection.names.has(row.transaction.name)}
                    onSelect={(range) => {
                      select(row.transaction.name, range);
                    }}
                  />
                );
              })}
            </div>
          </div>
        </Card>
      </Page>
    </AccountOptionsContext>
  );
}
