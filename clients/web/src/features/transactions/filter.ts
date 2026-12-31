import type { components } from "../../lib/api-schema";

/** The page's filters, as kept in the URL. */
export const FILTER_KEYS = [
  "from_date",
  "to_date",
  "account_name",
  "currency",
  "unassigned",
  "last_import",
  "issues",
  "show",
] as const;
export type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

/** The kinds of journal lines, which `show` (comma-separated, absent for all)
 * picks from. */
export const KINDS = [
  ["transactions", "Transactions"],
  ["balances", "Balances"],
  ["attachments", "Attachments"],
] as const;
export type Kind = (typeof KINDS)[number][0];

export const shownKinds = (show: string | undefined): ReadonlySet<Kind> =>
  new Set(
    KINDS.map(([kind]) => kind).filter(
      (kind) => !show || show.split(",").includes(kind),
    ),
  );

type Transaction = components["schemas"]["TransactionResource"];

const quote = (value: string) => `"${value.replace(/["\\]/g, "\\$&")}"`;

/** Maps the page's filters onto the API's AIP-160 `filter` and `order_by`. */
export function toListQuery(filters: Filters): {
  filter?: string;
  order_by: string;
} {
  const {
    from_date,
    to_date,
    account_name,
    currency,
    unassigned,
    last_import,
  } = filters;
  const terms: string[] = [];
  if (from_date) terms.push(`transaction_date >= ${quote(from_date)}`);
  if (to_date) terms.push(`transaction_date <= ${quote(to_date)}`);
  if (account_name && currency) {
    // One posting must match both, e.g. the USD leg of a broker account.
    terms.push(
      `postings:(account_name:${quote(account_name)} AND units.symbol = ${quote(currency)})`,
    );
  } else if (account_name) {
    terms.push(`postings.account_name:${quote(account_name)}`);
  } else if (currency) {
    terms.push(`postings.units.symbol:${quote(currency)}`);
  }
  if (unassigned) terms.push("has_unassigned_postings()");
  if (last_import) terms.push("in_last_import()");
  return {
    ...(terms.length > 0 && { filter: terms.join(" AND ") }),
    order_by: "transaction_date desc",
  };
}

/** The same filters, applied in the browser to an already loaded transaction
 * (the issues view loads transactions by name, so the API cannot filter
 * them). Mirrors the API's semantics for these few fields. */
export function matchesFilters(t: Transaction, filters: Filters): boolean {
  const { from_date, to_date, account_name, currency, unassigned } = filters;
  const inAccount = (name: string | null | undefined) =>
    !account_name ||
    name === account_name ||
    (name ?? "").startsWith(`${account_name}:`);
  return (
    (!from_date || t.transaction_date >= from_date) &&
    (!to_date || t.transaction_date <= to_date) &&
    (!(account_name || currency) ||
      t.postings.some(
        (p) =>
          inAccount(p.account_name) &&
          (!currency || p.units.symbol === currency),
      )) &&
    (!unassigned || t.postings.some((p) => !p.account))
  );
}
