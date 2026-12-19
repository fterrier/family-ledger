import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  FILTER_KEYS,
  type Filters,
  rowsOf,
  useAccounts,
  useSaveTransaction,
  useTransactionPages,
} from "./api";
import { type Account, applyEdit, type Edit, isActiveOn } from "./edit";
import type { Row } from "./rows";
import styles from "./transactions.module.css";

const ROW_HEIGHT = 32;
const amountFormat = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 8,
});

type Column = "payee" | "narration" | "account" | "amount";
type Editing = { key: string; column: Column } | null;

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
      {Object.keys(filters).length > 0 && (
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setFilters({
              from_date: "",
              to_date: "",
              account_name: "",
              currency: "",
            });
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

/** Which cells of a row can be edited inline. */
function editable(row: Row, column: Column): boolean {
  if (column === "payee") return row.first;
  if (column === "narration") return true;
  return row.postingIndex !== null && !row.hasCostPrice;
}

/** Turns a committed cell value into an edit, or an error message. */
function toEdit(
  row: Row,
  column: Column,
  value: string,
  accounts: Account[],
): Edit | string | null {
  const postingIndex = row.postingIndex ?? -1;
  switch (column) {
    case "payee":
      return value === row.payee ? null : { kind: "payee", value };
    case "narration":
      return value === row.narration ? null : { kind: "narration", value };
    case "amount":
      if (value === row.amount) return null;
      return /^-?(\d+\.?\d*|\.\d+)$/.test(value)
        ? { kind: "amount", postingIndex, amount: value }
        : `Not a valid amount: ${value}`;
    case "account": {
      if (value === (row.destination ?? "")) return null;
      const account = accounts.find((a) => a.account_name === value);
      if (!account) return `Unknown account: ${value}`;
      if (!isActiveOn(account, row.date)) {
        return `${value} is not open on ${row.date}`;
      }
      return { kind: "account", postingIndex, account };
    }
  }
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

function GridRow({
  row,
  top,
  band,
  editing,
  onEdit,
  onDone,
}: {
  row: Row;
  top: number;
  band: boolean;
  editing: Column | null;
  onEdit: (column: Column) => void;
  onDone: (column: Column, value: string | null) => void;
}) {
  const cell = (
    column: Column | null,
    display: ReactNode,
    initial = "",
    className: string | undefined = "",
  ) => (
    <span
      role="cell"
      className={
        column && editable(row, column)
          ? `${className} ${styles.editable ?? ""}`
          : className
      }
      onClick={
        column && editable(row, column)
          ? () => {
              onEdit(column);
            }
          : undefined
      }
    >
      {column && editing === column ? (
        <CellInput
          label={`Edit ${column}`}
          initial={initial}
          {...(column === "account" && { list: "account-options" })}
          onDone={(value) => {
            onDone(column, value);
          }}
        />
      ) : (
        display
      )}
    </span>
  );

  return (
    <div
      role="row"
      className={[
        styles.row,
        band && styles.band,
        row.first && styles.newTransaction,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ transform: `translateY(${String(top)}px)` }}
    >
      {cell(null, row.first ? row.date : "", "", styles.date)}
      {cell("payee", row.first ? row.payee : "", row.payee, styles.payee)}
      {cell("narration", row.narration, row.narration, styles.narration)}
      {cell(null, <AccountName name={row.source} />)}
      {cell(
        "account",
        row.destination ? (
          <AccountName name={row.destination} />
        ) : (
          row.amount !== null && (
            <span className={styles.uncategorized}>Uncategorized</span>
          )
        ),
        row.destination ?? "",
      )}
      {cell(
        "amount",
        row.amount !== null && (
          <>
            {amountFormat.format(Number(row.amount))}{" "}
            <span className={styles.symbol}>{row.symbol}</span>
          </>
        ),
        row.amount ?? "",
        styles.amount,
      )}
    </div>
  );
}

export function TransactionsPage() {
  const [filters, setFilters] = useFilters();
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<string | null>(null);
  const query = useTransactionPages(filters);
  const accounts = useAccounts().data ?? [];
  const save = useSaveTransaction(setError);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const rows = useMemo(
    () => query.data?.pages.flatMap(rowsOf) ?? [],
    [query.data],
  );
  const transactionCount = useMemo(
    () => query.data?.pages.reduce((n, p) => n + p.transactions.length, 0) ?? 0,
    [query.data],
  );
  // Alternate shading per transaction, so split rows read as one unit.
  const bands = useMemo(() => {
    let index = -1;
    return rows.map((r) => (r.first ? ++index : index) % 2 === 1);
  }, [rows]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? 0;

  // Prefetch the next page well before the user reaches the end.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && lastIndex >= rows.length - 50) {
      void fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, lastIndex, rows.length]);

  const editingRow = editing && rows.find((r) => r.key === editing.key);

  const finishEdit = (row: Row, column: Column, value: string | null) => {
    setEditing(null);
    if (value === null) return;
    const edit = toEdit(row, column, value, accounts);
    if (typeof edit === "string") {
      setError(edit);
    } else if (edit) {
      setError(null);
      save.mutate(applyEdit(row.transaction, edit));
    }
  };

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1>Transactions</h1>
        {query.isSuccess && (
          <span className={styles.count}>
            {transactionCount}
            {query.hasNextPage ? "+" : ""} transactions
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
      {editingRow && editing.column === "account" && (
        <datalist id="account-options">
          {accounts
            .filter((a) => isActiveOn(a, editingRow.date))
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
              {["Date", "Payee", "Narration", "From", "To", "Amount"].map(
                (h) => (
                  <span
                    role="columnheader"
                    key={h}
                    className={h === "Amount" ? styles.amount : undefined}
                  >
                    {h}
                  </span>
                ),
              )}
            </div>
          </div>
          {query.isPending && (
            <p className={styles.status}>Loading transactions…</p>
          )}
          {query.isSuccess && rows.length === 0 && (
            <p className={styles.status}>
              No transactions match these filters.
            </p>
          )}
          <div
            role="rowgroup"
            className={styles.body}
            style={{ height: virtualizer.getTotalSize() }}
          >
            {items.map((item) => {
              const row = rows[item.index];
              return (
                row && (
                  <GridRow
                    key={row.key}
                    row={row}
                    top={item.start}
                    band={bands[item.index] ?? false}
                    editing={editing?.key === row.key ? editing.column : null}
                    onEdit={(column) => {
                      setEditing({ key: row.key, column });
                    }}
                    onDone={(column, value) => {
                      finishEdit(row, column, value);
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
