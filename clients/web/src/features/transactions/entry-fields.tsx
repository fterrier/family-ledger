import {
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { EntryKinds } from "../../components/edit-dialog";
import { AccountPicker } from "./account-picker";
import { type Account, accountOptionsFor } from "./edit";
import styles from "./entry-fields.module.css";
import { formatAmount } from "./format";

/** What every entry dialog gets: `entry` to edit, or null for a new one on
 * `date`, and the accounts to pick from. */
export type EntryProps<E> = {
  entry: E | null;
  date: string;
  accounts: readonly Account[];
  recent: readonly string[];
  /** For a new entry: the kinds it can be instead. */
  kinds?: EntryKinds | undefined;
  onDelete: () => Promise<void>;
  onClose: () => void;
};

/** The account named, or what is wrong: the light check before the
 * server's. */
export function findAccount(
  accounts: readonly Account[],
  name: string,
): Account | Error {
  const trimmed = name.trim();
  return (
    accounts.find((a) => a.account_name === trimmed) ??
    new Error(`No account "${trimmed}".`)
  );
}

/** An entry's account, suggesting the accounts open on its `date`. */
export function AccountField({
  value,
  date,
  accounts,
  recent,
  onChange,
}: {
  value: string;
  date: string;
  accounts: readonly Account[];
  recent: readonly string[];
  onChange: (account: string) => void;
}) {
  const options = useMemo(
    () => accountOptionsFor(accounts, date, recent),
    [accounts, date, recent],
  );
  return (
    <AccountPicker
      suggestOnFocus={false}
      aria-label="Account"
      placeholder="Account"
      options={options}
      value={value}
      onValueChange={onChange}
    />
  );
}

/** A line of an entry dialog, in the columns of the postings table. Its
 * text (not in a field) goes in a `text` span, placed like a field's. */
export function DialogLine({
  alone = false,
  children,
}: {
  /** The only line: no rule under it. */
  alone?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-line
      className={`${styles.line ?? ""} ${alone ? (styles.alone ?? "") : ""}`}
    >
      {children}
    </div>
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
    <div className={`${styles.money ?? ""} ${styles.field ?? ""}`}>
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

/** A plain decimal, as typed: the light check before the server's. */
export const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;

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
