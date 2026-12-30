import { useState } from "react";
import { DialogLine, MoneyField } from "../../components/dialog-lines";
import styles from "../../components/dialog-lines.module.css";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { cx } from "../../lib/cx";
import { AMOUNT, formatAmount, money } from "../../lib/format";
import type { Account, DoctorIssue } from "../../lib/ledger";
import type { BalanceInput } from "./api";
import { findAccount } from "./edit";
import { AccountField, type EntryProps } from "./entry-fields";
import type { BalanceAssertion } from "./rows";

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

type Draft = {
  account: string;
  assertion_date: string;
  amount: string;
  symbol: string;
};

/** The assertion the draft describes, or what is wrong with it (light
 * checks only: the server validates the rest). */
function fromDraft(
  draft: Draft,
  accounts: readonly Account[],
): BalanceInput | Error {
  const account = findAccount(accounts, draft.account);
  if (account instanceof Error) return account;
  const amount = draft.amount.trim();
  if (!AMOUNT.test(amount)) {
    return new Error("The balance is a number, like 1234.50.");
  }
  return {
    account: account.name,
    assertion_date: draft.assertion_date,
    amount: { amount, symbol: draft.symbol.trim() },
  };
}

/** The dialog for one balance assertion; a new one is in `symbol`. `issue`
 * is the doctor's finding on the stored one, once `checked`. */
export function BalanceDialog({
  entry,
  accountName,
  issue,
  checked,
  date,
  symbol,
  accounts,
  recent,
  kinds,
  onSave,
  onDelete,
  onClose,
}: EntryProps<BalanceAssertion> & {
  accountName: string;
  issue: DoctorIssue | undefined;
  checked: boolean;
  symbol: string;
  onSave: (body: BalanceInput) => Promise<void>;
}) {
  const [initial] = useState<Draft>(() => ({
    account: accountName,
    assertion_date: entry?.assertion_date ?? date,
    amount: entry?.amount.amount ?? "",
    symbol: entry?.amount.symbol ?? symbol,
  }));
  const fields: Field<Draft>[] = [
    {
      key: "account",
      placement: "title",
      render: (draft, set) => (
        <AccountField
          value={draft.account}
          date={draft.assertion_date}
          accounts={accounts}
          recent={recent}
          onChange={(account) => {
            set({ account });
          }}
        />
      ),
    },
    { key: "assertion_date", label: "Date", type: "date", placement: "corner" },
    {
      key: "amount",
      placement: "body",
      render: (draft, set) => (
        <>
          <DialogLine last>
            <span className={cx(styles.text, styles.label)}>
              Balance at the start of the day
            </span>
            <MoneyField
              amount={draft.amount}
              symbol={draft.symbol}
              onAmount={(amount) => {
                set({ amount });
              }}
              onSymbol={(symbol) => {
                set({ symbol });
              }}
            />
          </DialogLine>
          {entry &&
            checked &&
            JSON.stringify(draft) === JSON.stringify(initial) && (
              <Check assertion={entry} issue={issue} />
            )}
        </>
      ),
    },
  ];
  return (
    <EditDialog
      entity="balance"
      isNew={!entry}
      fields={fields}
      initial={initial}
      onSave={async (draft) => {
        const body = fromDraft(draft, accounts);
        if (body instanceof Error) throw body;
        await onSave(body);
      }}
      onDelete={onDelete}
      kinds={kinds}
      onClose={onClose}
    />
  );
}

/** What the ledger's check (the doctor) found for the stored assertion. */
function Check({
  assertion,
  issue,
}: {
  assertion: BalanceAssertion;
  issue: DoctorIssue | undefined;
}) {
  if (!issue) return <span className={styles.note}>Matches the ledger</span>;
  return (
    <p className={styles.problem}>
      {balanceOff(issue.details, assertion.amount.symbol) ?? issue.message}
    </p>
  );
}
