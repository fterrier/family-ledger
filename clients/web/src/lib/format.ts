/** A plain decimal, as typed: the light check before the server's. */
export const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;

const amountFormat = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 20,
});

/** Formats an amount from its decimal text, exactly: amounts never become
 * floating-point numbers in the browser. */
export const formatAmount = (amount: string) =>
  amountFormat.format(amount as `${number}`);

export const money = (m: { amount: string; symbol: string }) =>
  `${formatAmount(m.amount)} ${m.symbol}`;

/** A count and what it counts, in the singular for one: "3 accounts". */
export const count = (n: number, one: string, many = `${one}s`) =>
  `${String(n)} ${n === 1 ? one : many}`;

/** A count of the rows loaded so far: "100+ prices" while more remain. */
export const countLoaded = (n: number, more: boolean, one: string) =>
  more ? `${String(n)}+ ${one}s` : count(n, one);
