import { useState } from "react";
import { InputLine } from "../../components/dialog-lines";
import { EditDialog, type Field } from "../../components/edit-dialog";
import type { Account } from "../../lib/ledger";
import type { AccountInput } from "./api";

type Draft = {
  account_name: string;
  effective_start_date: string;
  /** Empty while the account stays open. */
  effective_end_date: string;
};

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
          <InputLine
            type="date"
            label="Opens on"
            value={draft.effective_start_date}
            onChange={(effective_start_date) => {
              set({ effective_start_date });
            }}
          />
          <InputLine
            type="date"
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
