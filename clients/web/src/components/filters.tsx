import type { InputHTMLAttributes, ReactNode } from "react";
import { useSearchParams } from "react-router";
import styles from "./filters.module.css";

type FilterValues<K extends string> = Partial<Record<K, string>>;

/** A page's filters, kept in the URL under `keys`; an empty value removes
 * one. */
export function useUrlFilters<K extends string>(
  keys: readonly K[],
): [FilterValues<K>, (patch: FilterValues<K>) => void] {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(
    keys.flatMap((k) => (params.get(k) ? [[k, params.get(k)]] : [])),
  ) as FilterValues<K>;
  const setFilters = (patch: FilterValues<K>) => {
    setParams(
      (prev) => {
        for (const [key, value] of Object.entries(patch)) {
          if (value) prev.set(key, value as string);
          else prev.delete(key);
        }
        return prev;
      },
      { replace: true },
    );
  };
  return [filters, setFilters];
}

/** A filter's label and its control (an input, a picker). */
export function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className={styles.field}>
      {label}
      {children}
    </label>
  );
}

/** A labelled filter input. */
export function FilterInput({
  label,
  value,
  onValue,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  label: string;
  value: string | undefined;
  onValue: (value: string) => void;
}) {
  return (
    <FilterField label={label}>
      <input
        {...props}
        value={value ?? ""}
        onChange={(e) => {
          onValue(e.target.value.trim());
        }}
      />
    </FilterField>
  );
}

const thisYear = new Date().getFullYear();
const YEARS = [thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map(String);

type DateRangeValue = {
  from_date?: string | undefined;
  to_date?: string | undefined;
};

/** From and To dates, and a button per recent year that sets both. */
export function DateRange({
  from_date,
  to_date,
  onChange,
}: DateRangeValue & {
  onChange: (range: { from_date: string; to_date: string }) => void;
}) {
  return (
    <>
      <div className="segmented">
        {YEARS.map((year) => {
          const active =
            from_date === `${year}-01-01` && to_date === `${year}-12-31`;
          return (
            <button
              key={year}
              type="button"
              aria-pressed={active}
              onClick={() => {
                onChange(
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
      <FilterInput
        label="From"
        type="date"
        value={from_date}
        onValue={(value) => {
          onChange({ from_date: value, to_date: to_date ?? "" });
        }}
      />
      <FilterInput
        label="To"
        type="date"
        value={to_date}
        onValue={(value) => {
          onChange({ from_date: from_date ?? "", to_date: value });
        }}
      />
    </>
  );
}

/** Clears every filter, shown while one is set. */
export function ClearFilters({
  active,
  onClear,
}: {
  active: boolean;
  onClear: () => void;
}) {
  return (
    active && (
      <button type="button" className="ghost" onClick={onClear}>
        Clear
      </button>
    )
  );
}

/** Says how many entries were edited under the filters (they stay in the
 * list, marked), with Refresh to reload it without them. */
export function KeptNote({
  count,
  onRefresh,
}: {
  count: number;
  onRefresh: () => void;
}) {
  return (
    count > 0 && (
      <span role="status" className={styles.kept}>
        {count === 1
          ? "1 entry edited since filtering"
          : `${String(count)} entries edited since filtering`}
        <button type="button" className="ghost" onClick={onRefresh}>
          Refresh
        </button>
      </span>
    )
  );
}
