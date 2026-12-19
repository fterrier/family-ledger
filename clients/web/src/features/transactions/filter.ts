/** The page's filters, as kept in the URL. */
export const FILTER_KEYS = [
  "from_date",
  "to_date",
  "account_name",
  "currency",
  "unassigned",
] as const;
export type Filters = Partial<Record<(typeof FILTER_KEYS)[number], string>>;

const quote = (value: string) => `"${value.replace(/["\\]/g, "\\$&")}"`;

/** Maps the page's filters onto the API's AIP-160 `filter` and `order_by`. */
export function toListQuery(filters: Filters): {
  filter?: string;
  order_by: string;
} {
  const { from_date, to_date, account_name, currency, unassigned } = filters;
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
  return {
    ...(terms.length > 0 && { filter: terms.join(" AND ") }),
    order_by: "transaction_date desc",
  };
}
