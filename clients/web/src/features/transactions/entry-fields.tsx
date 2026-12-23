import { useMemo } from "react";
import type { EntryKinds } from "../../components/edit-dialog";
import { AccountPicker } from "./account-picker";
import { type Account, accountOptionsFor } from "./edit";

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
