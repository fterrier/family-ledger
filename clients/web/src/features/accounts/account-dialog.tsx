import { useState } from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { cx } from "../../lib/cx";
import type { AccountInput } from "../transactions/api";
import type { Account } from "../transactions/edit";
import { DialogLine } from "../transactions/entry-fields";
import entry from "../transactions/entry-fields.module.css";

type Draft = {
  account_name: string;
  effective_start_date: string;
  /** Empty while the account stays open. */
  effective_end_date: string;
};

/** A date line of the dialog: what it is, then the date. */
function DateLine({
  label,
  value,
  last,
  onChange,
}: {
  label: string;
  value: string;
  last?: boolean | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <DialogLine last={last}>
      <span className={cx(entry.text, entry.label)}>{label}</span>
      <input
        type="date"
        aria-label={label}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </DialogLine>
  );
}

/** The dialog for one account (null for a new one): its name and the
 * dates it is open between. Accounts are closed, never deleted. */
export function AccountDialog({
  account,
  onSave,
  onClose,
}: {
  account: Account | null;
  onSave: (body: AccountInput) => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<Draft>(() => ({
    account_name: account?.account_name ?? "",
    effective_start_date: account?.effective_start_date ?? "",
    effective_end_date: account?.effective_end_date ?? "",
  }));
  const fields: Field<Draft>[] = [
    {
      key: "account_name",
      label: "Account",
      type: "text",
      placement: "title",
    },
    {
      key: "dates",
      placement: "body",
      render: (draft, set) => (
        <>
          <DateLine
            label="Opens on"
            value={draft.effective_start_date}
            onChange={(effective_start_date) => {
              set({ effective_start_date });
            }}
          />
          <DateLine
            label="Closes on"
            value={draft.effective_end_date}
            last
            onChange={(effective_end_date) => {
              set({ effective_end_date });
            }}
          />
        </>
      ),
    },
  ];
  return (
    <EditDialog
      entity="account"
      isNew={!account}
      fields={fields}
      initial={initial}
      onSave={(draft) =>
        onSave({
          account_name: draft.account_name.trim(),
          effective_start_date: draft.effective_start_date,
          effective_end_date: draft.effective_end_date || null,
        })
      }
      onClose={onClose}
    />
  );
}
