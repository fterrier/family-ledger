/** A plain decimal, as typed: the light check before the server's. */
export const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;

const amountFormat = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 20,
});

const fixedFormats = new Map<number, Intl.NumberFormat>();

/** Formats an amount from its decimal text, exactly: amounts never become
 * floating-point numbers in the browser. With `decimals`, shows that many,
 * rounding the text's digits (for display only). */
export function formatAmount(amount: string, decimals?: number) {
  let format = amountFormat;
  if (decimals !== undefined) {
    format =
      fixedFormats.get(decimals) ??
      new Intl.NumberFormat(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    fixedFormats.set(decimals, format);
  }
  return format.format(amount as `${number}`);
}

export const money = (m: { amount: string; symbol: string }) =>
  `${formatAmount(m.amount)} ${m.symbol}`;

/** A count and what it counts, in the singular for one: "3 accounts". */
export const count = (n: number, one: string, many = `${one}s`) =>
  `${String(n)} ${n === 1 ? one : many}`;

/** A count of the rows loaded so far: "100+ prices" while more remain. */
export const countLoaded = (n: number, more: boolean, one: string) =>
  more ? `${String(n)}+ ${one}s` : count(n, one);

/** A field name as a label: "balance_assertions" → "Balance assertions". */
export const humanize = (key: string) =>
  key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
