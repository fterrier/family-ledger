import {
  type InputHTMLAttributes,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { formatAmount } from "./format";

/** A plain decimal, as typed: the light check before the server's. */
export const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;

/** An amount, shown formatted (from its text, exactly) except while edited. */
export function AmountInput({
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
