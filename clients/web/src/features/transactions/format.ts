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
