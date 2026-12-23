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

/** A failed balance check as the doctor details it: the actual balance
 * and the difference, both as the server sent them. Short enough for a
 * journal line. */
export const balanceOff = (
  details: Partial<Record<string, string>> | undefined,
  symbol: string,
) =>
  details?.actual_amount
    ? `Actual ${money({
        amount: details.actual_amount,
        symbol: details.symbol ?? symbol,
      })}, off by ${formatAmount(details.diff ?? "")}`
    : null;
