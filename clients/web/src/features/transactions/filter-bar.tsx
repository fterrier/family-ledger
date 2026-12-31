import { useContext, useMemo } from "react";
import {
  ClearFilters,
  DateRange,
  FilterField,
  FilterInput,
  useUrlFilters,
} from "../../components/filters";
import filterStyles from "../../components/filters.module.css";
import { Picker } from "../../components/picker";
import { count } from "../../lib/format";
import { AccountOptionsContext } from "./entry-fields";
import { FILTER_KEYS, type Filters, KINDS, shownKinds } from "./filter";
import styles from "./transactions.module.css";

export const useFilters = () => useUrlFilters(FILTER_KEYS);

const UNASSIGNED = "Unassigned";

export function FilterBar({
  filters,
  setFilters,
}: {
  filters: Filters;
  setFilters: (patch: Filters) => void;
}) {
  const accountOptions = useContext(AccountOptionsContext);
  // "Unassigned" is the account of postings that have none: listed first.
  const filterOptions = useMemo(
    () => ({
      ...accountOptions,
      open: [UNASSIGNED, ...accountOptions.open],
    }),
    [accountOptions],
  );
  return (
    <div role="search" aria-label="Filters" className={styles.toolbar}>
      <DateRange
        from_date={filters.from_date}
        to_date={filters.to_date}
        onChange={setFilters}
      />
      <FilterField label="Account">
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
      </FilterField>
      <FilterInput
        label="Currency"
        className={styles.currency}
        placeholder="Any"
        value={filters.currency}
        onValue={(currency) => {
          setFilters({ currency });
        }}
      />
      <div className={filterStyles.field}>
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
      <div className="segmented">
        <button
          type="button"
          aria-pressed={Boolean(filters.last_import)}
          title="Show only the transactions of the latest import"
          onClick={() => {
            setFilters({ last_import: filters.last_import ? "" : "1" });
          }}
        >
          Last import
        </button>
      </div>
      <ClearFilters
        active={Object.keys(filters).length > 0}
        onClear={() => {
          setFilters(Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])));
        }}
      />
    </div>
  );
}

/** The doctor's issues, as a filter: shown once it flagged some (or while
 * on). In the title line, as it comes and goes. */
export function IssuesToggle({
  filters,
  setFilters,
  issueCount,
}: {
  filters: Filters;
  setFilters: (patch: Filters) => void;
  /** How many entries the doctor flagged, once it has run. */
  issueCount: number | undefined;
}) {
  return (
    (filters.issues || Boolean(issueCount)) && (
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
    )
  );
}
