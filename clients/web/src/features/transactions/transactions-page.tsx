import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router";
import { FILTER_KEYS, type Filters, useTransactionRows } from "./api";
import type { Row } from "./rows";
import styles from "./transactions.module.css";

const ROW_HEIGHT = 32;
const amountFormat = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 8,
});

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

function GridRow({ row, top }: { row: Row; top: number }) {
  return (
    <div
      role="row"
      className={`${styles.row ?? ""} ${row.first ? (styles.newTransaction ?? "") : ""}`}
      style={{ transform: `translateY(${String(top)}px)` }}
    >
      <span role="cell">{row.first ? row.date : ""}</span>
      <span role="cell">{row.first ? row.payee : ""}</span>
      <span role="cell">{row.narration}</span>
      <span role="cell">{row.source}</span>
      <span role="cell">
        {row.destination ??
          (row.amount !== null && (
            <span className={styles.uncategorized}>Uncategorized</span>
          ))}
      </span>
      <span role="cell" className={styles.amount}>
        {row.amount !== null &&
          `${amountFormat.format(Number(row.amount))} ${row.symbol ?? ""}`}
      </span>
    </div>
  );
}

export function TransactionsPage() {
  const [filters, setFilter] = useFilters();
  const query = useTransactionRows(filters);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  const rows = useMemo(
    () => query.data?.pages.flatMap((p) => p.rows) ?? [],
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

  return (
    <section>
      <h1>Transactions</h1>
      <FilterBar filters={filters} setFilter={setFilter} />
      {query.isError && <p role="alert">Could not load transactions.</p>}
      {query.isSuccess && rows.length === 0 && (
        <p>No transactions match these filters.</p>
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
            return row && <GridRow key={row.key} row={row} top={item.start} />;
          })}
        </div>
      </div>
    </section>
  );
}
