import { createContext, useMemo } from "react";
import type { EntryKinds } from "../../components/edit-dialog";
import { Picker, type PickerOptions } from "../../components/picker";
import type { Account } from "../../lib/ledger";
import { accountOptionsFor } from "./edit";

/** The accounts the journal's pickers offer: open on the date being edited,
 * closed on it, and recently used. */
export const AccountOptionsContext = createContext<PickerOptions>({
  open: [],
  closed: [],
  recent: [],
});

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
    <Picker
      suggestOnFocus={false}
      aria-label="Account"
      placeholder="Account"
      options={options}
      value={value}
      onValueChange={onChange}
    />
  );
}
