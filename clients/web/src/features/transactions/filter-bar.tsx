import { useContext, useMemo } from "react";
import { useSearchParams } from "react-router";
import { count } from "../../lib/format";
import { FILTER_KEYS, type Filters, KINDS, shownKinds } from "./filter";
import { Picker } from "../../components/picker";
import { AccountOptionsContext } from "./entry-fields";
import styles from "./transactions.module.css";

type SetFilters = (patch: Filters) => void;

export function useFilters(): [Filters, SetFilters] {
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

const UNASSIGNED = "Unassigned";
const thisYear = new Date().getFullYear();
const YEARS = [thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map(String);

export function FilterBar({
  filters,
  setFilters,
  issueCount,
}: {
  filters: Filters;
  setFilters: SetFilters;
  /** How many entries the doctor flagged, once it has run. */
  issueCount: number | undefined;
}) {
  const accountOptions = useContext(AccountOptionsContext);
  // "Unassigned" is the account of postings that have none: listed first.
  const filterOptions = useMemo(
    () => ({
      ...accountOptions,
      open: [UNASSIGNED, ...accountOptions.open],
      recent: [UNASSIGNED, ...accountOptions.recent],
    }),
    [accountOptions],
  );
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
    <div role="search" aria-label="Filters" className={styles.toolbar}>
      <div className="segmented">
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
      <label className={styles.field}>
        Account
        <Picker
          // Named explicitly: the label also holds the option list.
          aria-label="Account"
          options={filterOptions}
          className={styles.search}
          placeholder="e.g. Expenses:Food"
          value={filters.unassigned ? UNASSIGNED : (filters.account_name ?? "")}
          onValueChange={(value) => {
            const name = value.trim();
            setFilters(
              name === UNASSIGNED
                ? { unassigned: "1", account_name: "" }
                : { account_name: name, unassigned: "" },
            );
          }}
        />
      </label>
      {field("currency", "Currency", {
        className: styles.currency,
        placeholder: "Any",
      })}
      <div className={styles.field}>
        Show
        <div role="group" aria-label="Show" className="segmented">
          {KINDS.map(([kind, label]) => {
            const shown = shownKinds(filters.show);
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={shown.has(kind)}
                onClick={() => {
                  const next = KINDS.map(([k]) => k).filter(
                    (k) => shown.has(k) !== (k === kind),
                  );
                  // At least one kind stays shown.
                  if (next.length === 0) return;
                  setFilters({
                    show: next.length === KINDS.length ? "" : next.join(","),
                  });
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {(filters.issues || Boolean(issueCount)) && (
        <button
          type="button"
          className={styles.issuesToggle}
          aria-pressed={Boolean(filters.issues)}
          title="Show only what the doctor flagged"
          onClick={() => {
            setFilters({ issues: filters.issues ? "" : "1" });
          }}
        >
          {count(issueCount ?? 0, "issue")}
        </button>
      )}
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
