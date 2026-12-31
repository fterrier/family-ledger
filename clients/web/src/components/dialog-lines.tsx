import {
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cx } from "../lib/cx";
import { AMOUNT, formatAmount } from "../lib/format";
import styles from "./dialog-lines.module.css";

/** A line of an entry dialog, in the columns of the postings table. Its
 * text (not in a field) goes in a `text` span, placed like a field's. */
export function DialogLine({
  last = false,
  children,
}: {
  /** The last line, above the footer: no rule under it. */
  last?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <div data-line className={cx(styles.line, last && styles.last)}>
      {children}
    </div>
  );
}

/** An action on a line (Remove), shown while the line is hovered or
 * edited; Tab skips it. */
export function LineAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cx("ghost", styles.action)}
      tabIndex={-1}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A line with one value: its label where a posting has its account, then
 * the field. */
export function LabelLine({
  label,
  note,
  last,
  children,
}: {
  label: string;
  /** What the value is for, under the line's fields. */
  note?: string | null | undefined;
  last?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <DialogLine last={last}>
      <span className={cx(styles.text, styles.label)}>{label}</span>
      {children}
      {note && <p className={styles.lineNote}>{note}</p>}
    </DialogLine>
  );
}

/** A labelled line with a plain field: a text, a date. A text field says
 * what goes in it, as every empty field does. */
export function InputLine({
  label,
  note,
  type = "text",
  value,
  last,
  onChange,
}: {
  label: string;
  note?: string | null | undefined;
  type?: "text" | "date";
  value: string;
  last?: boolean | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <LabelLine label={label} note={note} last={last}>
      <input
        type={type}
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </LabelLine>
  );
}

/** An amount and its currency, as one field: in a posting as in a balance.
 * The currency is skipped by Tab (it rarely changes). */
export function MoneyField({
  label,
  amount,
  symbol,
  placeholder = "Amount",
  title,
  onAmount,
  onSymbol,
  onKeyDown,
}: {
  /** Names the two parts: "Posting 1" gives "Posting 1 amount" and
   * "Posting 1 currency"; none gives "Amount" and "Currency". */
  label?: string;
  amount: string;
  symbol: string;
  placeholder?: string;
  title?: string | undefined;
  onAmount: (amount: string) => void;
  onSymbol: (symbol: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className={cx(styles.money, styles.field)}>
      <AmountInput
        aria-label={label ? `${label} amount` : "Amount"}
        placeholder={placeholder}
        title={title}
        value={amount}
        onValue={onAmount}
        {...(onKeyDown && { onKeyDown })}
      />
      <input
        aria-label={label ? `${label} currency` : "Currency"}
        placeholder="Currency"
        tabIndex={-1}
        value={symbol}
        onChange={(e) => {
          onSymbol(e.target.value.toUpperCase());
        }}
      />
    </div>
  );
}

/** An amount the server computed, laid out like a MoneyField's text. */
export function MoneyText({
  amount,
  symbol,
}: {
  amount: string;
  symbol: string;
}) {
  return (
    <span className={styles.money}>
      <span className={styles.text}>{formatAmount(amount)}</span>{" "}
      <span className={styles.text}>{symbol}</span>
    </span>
  );
}

/** An amount, shown formatted (from its text, exactly) except while edited. */
function AmountInput({
  value,
  onValue,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValue: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  // Starting to edit swaps in the exact text: select it all, as a
  // spreadsheet does, so typing replaces it.
  useLayoutEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);
  return (
    <input
      {...props}
      ref={ref}
      inputMode="decimal"
      value={editing || !AMOUNT.test(value) ? value : formatAmount(value)}
      onFocus={() => {
        setEditing(true);
      }}
      onBlur={() => {
        setEditing(false);
      }}
      onChange={(e) => {
        onValue(e.target.value);
      }}
    />
  );
}
