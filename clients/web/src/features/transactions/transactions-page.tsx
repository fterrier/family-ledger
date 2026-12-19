import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  FILTER_KEYS,
  type Filters,
  type DoctorIssue,
  useAccounts,
  useBalanceAssertions,
  useDoctorIssues,
  useSaveTransaction,
  useTransactionsByName,
  useTransactionPages,
} from "./api";
import { type Account, applyEdit, type Edit, isActiveOn } from "./edit";
import { matchesFilters } from "./filter";
import {
  type BalanceAssertion,
  journalRows,
  type Posting,
  type Row,
} from "./rows";

/** Rows that belong to a transaction (everything but balance assertions). */
type TxRow = Exclude<Row, { kind: "balance" }>;
import styles from "./transactions.module.css";

const HEADER_HEIGHT = 36;
const LINE_HEIGHT = 30;
const amountFormat = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 8,
});

type Field = "payee" | "narration" | "account" | "amount";
type Editing = { key: string; field: Field } | null;

type SetFilters = (patch: Filters) => void;

function useFilters(): [Filters, SetFilters] {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(
    FILTER_KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)]] : [])),
  ) as Filters;
  const setFilters: SetFilters = (patch) => {
    setParams(
      (prev) => {
        for (const [key, value] of Object.entries(patch)) {
          if (value) prev.set(key, value);
          else prev.delete(key);
        }
        return prev;
      },
      { replace: true },
    );
  };
  return [filters, setFilters];
}

const thisYear = new Date().getFullYear();
const YEARS = [thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map(String);

function FilterBar({
  filters,
  setFilters,
}: {
  filters: Filters;
  setFilters: SetFilters;
}) {
  const field = (
    key: keyof Filters,
    label: string,
    props: {
      type?: string;
      className?: string | undefined;
      placeholder?: string;
    } = {},
  ) => (
    <label className={styles.field}>
      {label}
      <input
        {...props}
        value={filters[key] ?? ""}
        onChange={(e) => {
          setFilters({ [key]: e.target.value.trim() });
        }}
      />
    </label>
  );
  return (
    <div className={styles.toolbar}>
      <div className={styles.pills}>
        {YEARS.map((year) => {
          const active =
            filters.from_date === `${year}-01-01` &&
            filters.to_date === `${year}-12-31`;
          return (
            <button
              key={year}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setFilters(
                  active
                    ? { from_date: "", to_date: "" }
                    : { from_date: `${year}-01-01`, to_date: `${year}-12-31` },
                );
              }}
            >
              {year}
            </button>
          );
        })}
      </div>
      {field("from_date", "From", { type: "date" })}
      {field("to_date", "To", { type: "date" })}
      {field("account_name", "Account", {
        className: styles.search,
        placeholder: "e.g. Expenses:Food",
      })}
      {field("currency", "Currency", {
        className: styles.currency,
        placeholder: "Any",
      })}
      <div className={styles.pills}>
        <button
          type="button"
          aria-pressed={Boolean(filters.unassigned)}
          title="Transactions with postings that still need an account"
          onClick={() => {
            setFilters({ unassigned: filters.unassigned ? "" : "1" });
          }}
        >
          Unassigned
        </button>
        <button
          type="button"
          aria-pressed={Boolean(filters.issues)}
          title="Transactions and balance assertions the doctor flagged"
          onClick={() => {
            setFilters({ issues: filters.issues ? "" : "1" });
          }}
        >
          Issues
        </button>
      </div>
      {Object.keys(filters).length > 0 && (
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setFilters(Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])));
          }}
        >
          Clear
        </button>
      )}
    </div>
  );
}

/** An account path with the leaf emphasized: "Expenses:Food:" + "Groceries". */
function AccountName({ name }: { name: string | null }) {
  if (!name) return null;
  const cut = name.lastIndexOf(":") + 1;
  return (
    <span title={name}>
      <span className={styles.path}>{name.slice(0, cut)}</span>
      {name.slice(cut)}
    </span>
  );
}

const NO_ACCOUNTS: Account[] = [];
const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;
const money = (m: { amount: string; symbol: string }) =>
  `${amountFormat.format(Number(m.amount))} ${m.symbol}`;

/** Turns a committed value into an edit, or an error message. Only light
 * sanity checks here; the server validates everything else. */
function toEdit(
  row: TxRow,
  field: Field,
  value: string,
  accounts: Account[],
): Edit | string | null {
  const { transaction } = row;
  if (field === "payee" || field === "narration") {
    return value === (transaction[field] ?? "") ? null : { kind: field, value };
  }
  if (row.kind !== "posting") return null;
  const postingIndex = row.index;
  if (field === "amount") {
    if (value === row.posting.units.amount) return null;
    return AMOUNT.test(value)
      ? { kind: "amount", postingIndex, amount: value }
      : `Not a valid amount: ${value}`;
  }
  if (value === (row.posting.account_name ?? "")) return null;
  const account = accounts.find((a) => a.account_name === value);
  return account
    ? { kind: "account", postingIndex, account }
    : `Unknown account: ${value}`;
}

function CellInput({
  label,
  initial,
  list,
  onDone,
}: {
  label: string;
  initial: string;
  list?: string;
  /** Called once with the value, or null when cancelled. */
  onDone: (value: string | null) => void;
}) {
  const cancelled = useRef(false);
  return (
    <input
      aria-label={label}
      defaultValue={initial}
      list={list}
      autoFocus
      onKeyDown={(e) => {
        if (e.key === "Escape") cancelled.current = true;
        if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
      }}
      onBlur={(e) => {
        onDone(cancelled.current ? null : e.currentTarget.value.trim());
      }}
    />
  );
}

/** A clickable value that turns into an input while being edited. */
function Editable({
  field,
  editing,
  initial,
  onEdit,
  onDone,
  className,
  children,
}: {
  field: Field;
  editing: Field | null;
  initial: string;
  onEdit: (field: Field) => void;
  onDone: (field: Field, value: string | null) => void;
  className?: string | undefined;
  children: ReactNode;
}) {
  if (editing === field) {
    return (
      <CellInput
        label={`Edit ${field}`}
        initial={initial}
        {...(field === "account" && { list: "account-options" })}
        onDone={(value) => {
          onDone(field, value);
        }}
      />
    );
  }
  return (
    <span
      className={`${styles.editable ?? ""} ${className ?? ""}`}
      onClick={() => {
        onEdit(field);
      }}
    >
      {children}
    </span>
  );
}

function Annotation({ posting }: { posting: Posting }) {
  return (
    <>
      {posting.cost && `{${money(posting.cost)}}`}
      {posting.cost && posting.price && " "}
      {posting.price && `@ ${money(posting.price)}`}
    </>
  );
}

function DraftLine({
  symbol,
  onAdd,
  onCancel,
}: {
  symbol: string;
  onAdd: (account: string, amount: string, symbol: string) => void;
  onCancel: () => void;
}) {
  return (
    <form
      className={styles.draft}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const [amount = "", currency = symbol] = (form.get("amount") as string)
          .trim()
          .split(/\s+/);
        onAdd((form.get("account") as string).trim(), amount, currency);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <input
        name="account"
        aria-label="New posting account"
        placeholder="Account"
        list="account-options"
        autoFocus
        required
      />
      <input
        name="amount"
        aria-label="New posting amount"
        placeholder={`Amount (${symbol})`}
        required
      />
      <button className="primary">Add</button>
      <button type="button" className="ghost" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function Issues({ issues }: { issues: DoctorIssue[] }) {
  return (
    <span
      className={styles.issue}
      title={issues.map((i) => i.message).join("\n")}
    >
      {issues.map((i) => i.message).join(" · ")}
    </span>
  );
}

function BalanceLine({
  assertion,
  accountName,
  issue,
  top,
}: {
  assertion: BalanceAssertion;
  accountName: string;
  issue: DoctorIssue | undefined;
  top: number;
}) {
  const details = issue?.details;
  return (
    <div
      role="row"
      className={`${styles.row ?? ""} ${styles.balance ?? ""} ${issue ? (styles.failed ?? "") : ""}`}
      style={{ transform: `translateY(${String(top)}px)` }}
    >
      <span role="cell" className={styles.date}>
        {assertion.assertion_date}
      </span>
      <span role="cell" className={styles.description}>
        <span className={styles.balanceTag}>Balance</span>
        <AccountName name={accountName} />
      </span>
      <span role="cell" className={styles.amount}>
        {amountFormat.format(Number(assertion.amount.amount))}{" "}
        <span className={styles.symbol}>{assertion.amount.symbol}</span>
      </span>
      <span role="cell" className={styles.annotation}>
        {details?.actual_amount &&
          `actual ${money({ amount: details.actual_amount, symbol: details.symbol ?? assertion.amount.symbol })} · off by ${amountFormat.format(Number(details.diff))}`}
      </span>
      <span role="cell" />
    </div>
  );
}

function JournalLine({
  row,
  top,
  issues,
  editing,
  onEdit,
  onDone,
  onAddPosting,
  onRemovePosting,
  onAdd,
  onCancelAdd,
}: {
  row: TxRow;
  top: number;
  issues: DoctorIssue[] | undefined;
  editing: Field | null;
  onEdit: (field: Field) => void;
  onDone: (field: Field, value: string | null) => void;
  onAddPosting: () => void;
  onRemovePosting: () => void;
  onAdd: (account: string, amount: string, symbol: string) => void;
  onCancelAdd: () => void;
}) {
  const { transaction } = row;
  const edit = { editing, onEdit, onDone };
  const className = [
    styles.row,
    row.kind === "transaction" ? styles.header : styles.line,
    row.band && styles.band,
    row.kind === "transaction" && issues && styles.withIssues,
  ]
    .filter(Boolean)
    .join(" ");
  const style = { transform: `translateY(${String(top)}px)` };

  if (row.kind === "transaction") {
    return (
      <div role="row" className={className} style={style}>
        <span role="cell" className={styles.date}>
          {transaction.transaction_date}
        </span>
        <span role="cell" className={styles.description}>
          <Editable
            field="payee"
            initial={transaction.payee ?? ""}
            className={styles.payee}
            {...edit}
          >
            {transaction.payee || "—"}
          </Editable>
          {editing === "narration" || transaction.narration ? (
            <Editable
              field="narration"
              initial={transaction.narration ?? ""}
              className={styles.narration}
              {...edit}
            >
              {transaction.narration}
            </Editable>
          ) : (
            <button
              type="button"
              className={`ghost ${styles.reveal ?? ""}`}
              onClick={() => {
                onEdit("narration");
              }}
            >
              Add narration
            </button>
          )}
          {issues && <Issues issues={issues} />}
        </span>
        <span role="cell" />
        <span role="cell" />
        <span role="cell" className={styles.actions}>
          <button
            type="button"
            className={`ghost ${styles.reveal ?? ""}`}
            aria-label="Add posting"
            title="Add posting"
            onClick={onAddPosting}
          >
            +
          </button>
        </span>
      </div>
    );
  }

  if (row.kind === "draft") {
    return (
      <div role="row" className={className} style={style}>
        <span role="cell" />
        <span role="cell" className={styles.draftCell}>
          <DraftLine
            symbol={transaction.postings[0]?.units.symbol ?? "CHF"}
            onAdd={onAdd}
            onCancel={onCancelAdd}
          />
        </span>
      </div>
    );
  }

  const { posting } = row;
  return (
    <div role="row" className={className} style={style}>
      <span role="cell" />
      <span role="cell" className={styles.account}>
        <Editable
          field="account"
          initial={posting.account_name ?? ""}
          {...edit}
        >
          {posting.account_name ? (
            <AccountName name={posting.account_name} />
          ) : (
            <span className={styles.unassigned}>Unassigned</span>
          )}
        </Editable>
      </span>
      <span role="cell" className={styles.amount}>
        <Editable field="amount" initial={posting.units.amount} {...edit}>
          <span>{amountFormat.format(Number(posting.units.amount))}</span>{" "}
          <span className={styles.symbol}>{posting.units.symbol}</span>
        </Editable>
      </span>
      <span role="cell" className={styles.annotation}>
        <Annotation posting={posting} />
      </span>
      <span role="cell" className={styles.actions}>
        {posting.account && (
          <button
            type="button"
            className={`ghost ${styles.reveal ?? ""}`}
            aria-label="Remove posting"
            title="Remove posting"
            onClick={onRemovePosting}
          >
            ×
          </button>
        )}
      </span>
    </div>
  );
}

export function TransactionsPage() {
  const [filters, setFilters] = useFilters();
  const [editing, setEditing] = useState<Editing>(null);
  const [addingTo, setAddingTo] = useState<string | null>(null);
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
  const pages = useTransactionPages(filters, !issuesView);
  const byName = useTransactionsByName(flagged, issuesView && !!issues);
  const query = issuesView ? byName : pages;
  const accounts = useAccounts().data ?? NO_ACCOUNTS;
  const balances = useBalanceAssertions().data;
  const save = useSaveTransaction(setError);
  const hasNextPage = !issuesView && pages.hasNextPage;
  const { isFetchingNextPage, fetchNextPage } = pages;
  const transactions = useMemo(() => {
    const loaded = query.data?.pages.flatMap((p) => p.transactions) ?? [];
    return issuesView
      ? loaded.filter((t) => matchesFilters(t, filters))
      : loaded;
  }, [query.data, issuesView, filters]);
  const accountNames = useMemo(
    () => new Map(accounts.map((a) => [a.name, a.account_name])),
    [accounts],
  );
  // The API cannot filter balance assertions yet, so apply the filters here.
  const shownBalances = useMemo(
    () =>
      (balances ?? []).filter((b) => {
        const name = accountNames.get(b.account) ?? "";
        const { from_date, to_date, account_name, currency } = filters;
        return (
          (!from_date || b.assertion_date >= from_date) &&
          (!to_date || b.assertion_date <= to_date) &&
          (!account_name ||
            name === account_name ||
            name.startsWith(`${account_name}:`)) &&
          (!currency || b.amount.symbol === currency) &&
          (!issuesView || issues?.has(b.name) === true)
        );
      }),
    [balances, accountNames, filters, issuesView, issues],
  );
  const rows = useMemo(
    () =>
      journalRows(transactions, addingTo, {
        balances: shownBalances,
        complete: query.isSuccess && !hasNextPage,
      }),
    [transactions, addingTo, shownBalances, query.isSuccess, hasNextPage],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) =>
      rows[i]?.kind === "transaction" || rows[i]?.kind === "balance"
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

  const editingRow =
    editing &&
    rows.find((r): r is TxRow => r.key === editing.key && r.kind !== "balance");
  const pickingAccount =
    (editingRow && editing.field === "account") || addingTo !== null;
  const pickingDate =
    editingRow?.transaction.transaction_date ??
    transactions.find((t) => t.name === addingTo)?.transaction_date;

  const apply = (row: TxRow, edit: Edit) => {
    setError(null);
    save.mutate(applyEdit(row.transaction, edit));
  };

  const finishEdit = (row: TxRow, field: Field, value: string | null) => {
    setEditing(null);
    if (value === null) return;
    const edit = toEdit(row, field, value, accounts);
    if (typeof edit === "string") setError(edit);
    else if (edit) apply(row, edit);
  };

  const addPosting = (
    row: TxRow,
    accountName: string,
    amount: string,
    symbol: string,
  ) => {
    const account = accounts.find((a) => a.account_name === accountName);
    if (!account) {
      setError(`Unknown account: ${accountName}`);
    } else if (!AMOUNT.test(amount)) {
      setError(`Not a valid amount: ${amount}`);
    } else {
      setAddingTo(null);
      apply(row, { kind: "add", account, units: { amount, symbol } });
    }
  };

  return (
    <section className={styles.page}>
      <header className={styles.pageHeader}>
        <h1>Transactions</h1>
        {query.isSuccess && (
          <span className={styles.count}>
            {transactions.length}
            {hasNextPage ? "+" : ""} transactions
          </span>
        )}
      </header>
      <FilterBar filters={filters} setFilters={setFilters} />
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
      {pickingAccount && (
        <datalist id="account-options">
          {accounts
            .filter((a) => !pickingDate || isActiveOn(a, pickingDate))
            .map((a) => (
              <option key={a.name} value={a.account_name} />
            ))}
        </datalist>
      )}
      <div className={styles.card}>
        <div
          ref={scrollRef}
          role="table"
          aria-label="Transactions"
          className={styles.grid}
        >
          <div role="rowgroup" className={styles.head}>
            <div role="row" className={styles.row}>
              <span role="columnheader">Date</span>
              <span role="columnheader">Description / Account</span>
              <span role="columnheader" className={styles.amount}>
                Amount
              </span>
              <span role="columnheader">Cost / Price</span>
              <span role="columnheader" />
            </div>
          </div>
          {query.isPending && (
            <p className={styles.status}>Loading transactions…</p>
          )}
          {query.isSuccess && rows.length === 0 && (
            <p className={styles.status}>
              {issuesView
                ? "No issues match these filters."
                : "No transactions match these filters."}
            </p>
          )}
          <div
            role="rowgroup"
            className={styles.body}
            style={{ height: virtualizer.getTotalSize() }}
          >
            {items.map((item) => {
              const row = rows[item.index];
              if (row?.kind === "balance") {
                return (
                  <BalanceLine
                    key={row.key}
                    assertion={row.assertion}
                    accountName={
                      accountNames.get(row.assertion.account) ??
                      row.assertion.account
                    }
                    issue={issues?.get(row.assertion.name)?.[0]}
                    top={item.start}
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
                    editing={editing?.key === row.key ? editing.field : null}
                    onEdit={(field) => {
                      setEditing({ key: row.key, field });
                    }}
                    onDone={(field, value) => {
                      finishEdit(row, field, value);
                    }}
                    onAddPosting={() => {
                      setAddingTo(row.transaction.name);
                    }}
                    onRemovePosting={() => {
                      if (row.kind === "posting") {
                        apply(row, { kind: "remove", postingIndex: row.index });
                      }
                    }}
                    onAdd={(account, amount, symbol) => {
                      addPosting(row, account, amount, symbol);
                    }}
                    onCancelAdd={() => {
                      setAddingTo(null);
                    }}
                  />
                )
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
