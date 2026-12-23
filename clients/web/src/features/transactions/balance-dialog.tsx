import { useMemo, useState } from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { AccountPicker } from "./account-picker";
import { AMOUNT, AmountInput } from "./amount-input";
import type { BalanceInput, DoctorIssue } from "./api";
import { type Account, accountOptionsFor } from "./edit";
import { formatAmount, money } from "./format";
import type { BalanceAssertion } from "./rows";
import styles from "./transaction-dialog.module.css";

type Draft = {
  account: string;
  assertion_date: string;
  amount: string;
  symbol: string;
};

type Kinds = Parameters<typeof EditDialog>[0]["kinds"];

/** The assertion the draft describes, or what is wrong with it (light
 * checks only: the server validates the rest). */
function fromDraft(
  draft: Draft,
  accounts: readonly Account[],
): BalanceInput | Error {
  const name = draft.account.trim();
  const account = accounts.find((a) => a.account_name === name);
  if (!account) return new Error(`No account "${name}".`);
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

/** The dialog for one balance assertion: editing `assertion` (`issue` is the
 * doctor's finding on it, if any), or a new one on `date` in `symbol`. */
export function BalanceDialog({
  assertion,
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
}: {
  assertion: BalanceAssertion | null;
  accountName: string;
  issue: DoctorIssue | undefined;
  /** Whether the ledger has been checked (the doctor's issues are in). */
  checked: boolean;
  date: string;
  symbol: string;
  accounts: readonly Account[];
  recent: readonly string[];
  kinds?: Kinds;
  onSave: (body: BalanceInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<Draft>(() => ({
    account: accountName,
    assertion_date: assertion?.assertion_date ?? date,
    amount: assertion?.amount.amount ?? "",
    symbol: assertion?.amount.symbol ?? symbol,
  }));
  const fields: Field<Draft>[] = [
    {
      key: "account",
      placement: "title",
      render: (draft, set) => (
        <Account draft={draft} set={set} accounts={accounts} recent={recent} />
      ),
    },
    { key: "assertion_date", label: "Date", type: "date", placement: "corner" },
    {
      key: "amount",
      placement: "body",
      render: (draft, set) => (
        <>
          <div className={`${styles.line ?? ""} ${styles.alone ?? ""}`}>
            <span className={styles.label}>
              Balance at the start of the day
            </span>
            <div className={styles.amount}>
              <AmountInput
                aria-label="Amount"
                placeholder="0.00"
                value={draft.amount}
                onValue={(amount) => {
                  set({ amount });
                }}
              />
              <input
                aria-label="Currency"
                className={styles.symbol}
                value={draft.symbol}
                onChange={(e) => {
                  set({ symbol: e.target.value.toUpperCase() });
                }}
              />
            </div>
          </div>
          {assertion &&
            checked &&
            JSON.stringify(draft) === JSON.stringify(initial) && (
              <Check assertion={assertion} issue={issue} />
            )}
        </>
      ),
    },
  ];
  return (
    <EditDialog
      title={assertion ? "Edit balance" : "New balance"}
      saveLabel={assertion ? "Save" : "Create"}
      fields={fields}
      initial={initial}
      onSave={async (draft) => {
        const body = fromDraft(draft, accounts);
        if (body instanceof Error) throw body;
        await onSave(body);
      }}
      {...(assertion && {
        onDelete: { label: "Delete balance", run: onDelete },
      })}
      {...(kinds && { kinds })}
      onClose={onClose}
    />
  );
}

function Account({
  draft,
  set,
  accounts,
  recent,
}: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  accounts: readonly Account[];
  recent: readonly string[];
}) {
  const options = useMemo(
    () => accountOptionsFor(accounts, draft.assertion_date, recent),
    [accounts, draft.assertion_date, recent],
  );
  return (
    <AccountPicker
      suggestOnFocus={false}
      aria-label="Account"
      placeholder="Account"
      options={options}
      value={draft.account}
      onValueChange={(account) => {
        set({ account });
      }}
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
  const details = issue?.details;
  if (!issue) return <span className={styles.note}>Matches the ledger</span>;
  return (
    <p className={styles.problem}>
      {details?.actual_amount
        ? `The ledger has ${money({
            amount: details.actual_amount,
            symbol: details.symbol ?? assertion.amount.symbol,
          })} here, off by ${formatAmount(details.diff ?? "")}`
        : issue.message}
    </p>
  );
}
