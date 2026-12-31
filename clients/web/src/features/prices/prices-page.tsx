import { useEffect, useMemo, useRef, useState } from "react";
import {
  ClearFilters,
  DateRange,
  KeptNote,
  FilterField,
  useUrlFilters,
} from "../../components/filters";
import filters from "../../components/filters.module.css";
import { DateCell, List, ListRow, RowButton } from "../../components/list";
import list from "../../components/list.module.css";
import { Card, Page } from "../../components/page";
import { Picker } from "../../components/picker";
import { Money } from "../../components/money";
import money from "../../components/money.module.css";
import { countLoaded } from "../../lib/format";
import { useKept, withKept } from "../../lib/kept";
import { useCommodities } from "../../lib/ledger";
import { getDefaultCurrency, getPriceDecimals } from "../../lib/preferences";
import {
  type Price,
  PRICE_FILTER_KEYS,
  usePricePages,
  usePriceWrites,
} from "./api";
import { PriceDialog } from "./price-dialog";
import styles from "./prices.module.css";

/** The prices, newest first, filtered by commodity and dates; more load as
 * the list is scrolled. Each opens in its dialog. */
export function PricesPage() {
  const [filter, setFilter] = useUrlFilters(PRICE_FILTER_KEYS);
  const pages = usePricePages(filter);
  const writes = usePriceWrites();
  const commodities = useCommodities();
  const symbols = useMemo(
    () => (commodities.data ?? []).map((c) => c.symbol),
    [commodities.data],
  );
  const options = useMemo(() => ({ open: symbols, closed: [] }), [symbols]);
  /** The price in the dialog: null for a new one. */
  const [opened, setOpened] = useState<{ price: Price | null } | null>(null);
  const kept = useKept(JSON.stringify(filter));
  const { entries: rows, stale } = useMemo(
    () =>
      withKept(
        pages.data?.pages.flatMap((p) => p.prices) ?? [],
        kept.of<Price>("prices"),
        (p) => p.price_date,
        !pages.hasNextPage,
      ),
    [pages.data, pages.hasNextPage, kept],
  );
  const filtered = Object.keys(filter).length > 0;
  const [decimals] = useState(getPriceDecimals);

  // The next page loads once the end of the list scrolls into view.
  const end = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  useEffect(() => {
    const target = end.current;
    if (!target || !hasNextPage || isFetchingNextPage) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void fetchNextPage();
    });
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, rows.length]);

  return (
    <Page
      title="Prices"
      count={pages.isSuccess && countLoaded(rows.length, hasNextPage, "price")}
      actions={
        <button
          type="button"
          className="primary"
          onClick={() => {
            setOpened({ price: null });
          }}
        >
          New
        </button>
      }
    >
      {opened && (
        <PriceDialog
          price={opened.price}
          date={new Date().toLocaleDateString("sv")}
          symbol={getDefaultCurrency() ?? ""}
          commodities={symbols}
          onSave={async (body) => {
            await writes.savePrice(opened.price, body);
          }}
          onDelete={async () => {
            if (opened.price) await writes.deletePrice(opened.price);
          }}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
      <div role="search" aria-label="Filters" className={filters.toolbar}>
        <DateRange
          from_date={filter.from_date}
          to_date={filter.to_date}
          onChange={setFilter}
        />
        <FilterField label="Commodity">
          <Picker
            // Named explicitly: the label also holds the option list.
            aria-label="Commodity"
            options={options}
            className={styles.search}
            placeholder="e.g. VTI"
            value={filter.commodity ?? ""}
            onValueChange={(value) => {
              setFilter({ commodity: value.trim() });
            }}
          />
        </FilterField>
        <KeptNote count={stale.size} onRefresh={kept.refresh} />
        <ClearFilters
          active={filtered}
          onClear={() => {
            setFilter({ commodity: "", from_date: "", to_date: "" });
          }}
        />
      </div>
      {pages.isError && (
        <div className="banner">
          <span role="alert">Could not load prices.</span>
        </div>
      )}
      <Card>
        <List
          label="Prices"
          columns={styles.columns}
          headers={[
            "Date",
            "Commodity",
            { label: "Price", className: money.amount },
          ]}
          status={
            pages.isPending
              ? "Loading prices…"
              : rows.length === 0
                ? filtered
                  ? "No prices match the filters."
                  : "No prices yet."
                : null
          }
        >
          {rows.map((price) => (
            <ListRow key={price.name} columns={styles.columns}>
              <DateCell date={price.price_date} kept={stale.has(price.name)} />
              <span role="gridcell">{price.base_symbol}</span>
              <span role="gridcell" className={money.amount}>
                <Money {...price.quote} decimals={decimals} />
              </span>
              <span role="gridcell" className={list.actions}>
                <RowButton
                  label={`Edit the price of ${price.base_symbol} on ${price.price_date}`}
                  title="Edit date, commodity and price"
                  onClick={() => {
                    setOpened({ price });
                  }}
                >
                  Edit
                </RowButton>
              </span>
            </ListRow>
          ))}
          <div ref={end} aria-hidden />
        </List>
      </Card>
    </Page>
  );
}
