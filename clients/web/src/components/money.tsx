import { formatAmount } from "../lib/format";
import styles from "./money.module.css";

/** An amount and its currency, as lists show them (in a cell of the
 * `amount` class): every digit, or rounded to `decimals`. */
export function Money({
  amount,
  symbol,
  decimals,
}: {
  amount: string;
  symbol: string;
  decimals?: number | undefined;
}) {
  return (
    <>
      <span>{formatAmount(amount, decimals)}</span>{" "}
      <span className={styles.symbol}>{symbol}</span>
    </>
  );
}
