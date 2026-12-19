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

function useFilters(): [Filters, (key: keyof Filters, value: string) => void] {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(
    FILTER_KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)]] : [])),
  ) as Filters;
  const setFilter = (key: keyof Filters, value: string) => {
    setParams(
      (prev) => {
        if (value) prev.set(key, value);
        else prev.delete(key);
        return prev;
      },
      { replace: true },
    );
  };
  return [filters, setFilter];
}

function FilterBar({
  filters,
  setFilter,
}: {
  filters: Filters;
  setFilter: (key: keyof Filters, value: string) => void;
}) {
  const field = (key: keyof Filters, label: string, type = "text") => (
    <label>
      {label}{" "}
      <input
        type={type}
        value={filters[key] ?? ""}
        onChange={(e) => {
          setFilter(key, e.target.value.trim());
        }}
      />
    </label>
  );
  return (
    <div className={styles.filters}>
      {field("from_date", "From", "date")}
      {field("to_date", "To", "date")}
      {field("account_name", "Account")}
      {field("currency", "Currency")}
    </div>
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
  editing,
  onEdit,
  onDone,
}: {
  row: Row;
  top: number;
  editing: Column | null;
  onEdit: (column: Column) => void;
  onDone: (column: Column, value: string | null) => void;
}) {
  const cell = (
    column: Column | null,
    display: ReactNode,
    initial = "",
    className = "",
  ) => (
    <span
      role="cell"
      className={className}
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
      className={`${styles.row ?? ""} ${row.first ? (styles.newTransaction ?? "") : ""}`}
      style={{ transform: `translateY(${String(top)}px)` }}
    >
      {cell(null, row.first ? row.date : "")}
      {cell("payee", row.first ? row.payee : "", row.payee)}
      {cell("narration", row.narration, row.narration)}
      {cell(null, row.source)}
      {cell(
        "account",
        row.destination ??
          (row.amount !== null && (
            <span className={styles.uncategorized}>Uncategorized</span>
          )),
        row.destination ?? "",
      )}
      {cell(
        "amount",
        row.amount !== null &&
          `${amountFormat.format(Number(row.amount))} ${row.symbol ?? ""}`,
        row.amount ?? "",
        styles.amount,
      )}
    </div>
  );
}

export function TransactionsPage() {
  const [filters, setFilter] = useFilters();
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
    <section>
      <h1>Transactions</h1>
      <FilterBar filters={filters} setFilter={setFilter} />
      {(error ?? query.isError) && (
        <p role="alert">{error ?? "Could not load transactions."}</p>
      )}
      {query.isSuccess && rows.length === 0 && (
        <p>No transactions match these filters.</p>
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
      <div
        ref={scrollRef}
        role="table"
        aria-label="Transactions"
        className={styles.grid}
      >
        <div role="rowgroup" className={styles.head}>
          <div role="row" className={styles.row}>
            {["Date", "Payee", "Narration", "From", "To", "Amount"].map((h) => (
              <span role="columnheader" key={h}>
                {h}
              </span>
            ))}
          </div>
        </div>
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
    </section>
  );
}
