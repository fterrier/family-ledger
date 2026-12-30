import { formatAmount } from "../lib/format";
import styles from "./money.module.css";

/** An amount and its currency, as lists show them (in a cell of the
 * `amount` class). */
export function Money({ amount, symbol }: { amount: string; symbol: string }) {
  return (
    <>
      <span>{formatAmount(amount)}</span>{" "}
      <span className={styles.symbol}>{symbol}</span>
    </>
  );
}
