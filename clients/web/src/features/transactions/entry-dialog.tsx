import {
  type DoctorIssue,
  useDeleteTransaction,
  useLedgerWrites,
  useWriteTransaction,
} from "./api";
import { AttachmentDialog } from "./attachment-dialog";
import { BalanceDialog } from "./balance-dialog";
import type { Account } from "./edit";
import type { Attachment, BalanceAssertion, Transaction } from "./rows";
import { TransactionDialog } from "./transaction-dialog";

/** The entry being edited, as it was when opened (null for a new one),
 * and its date (a new one starts on it). */
export type Opened =
  | { kind: "transaction"; entry: Transaction | null; date: string }
  | { kind: "balance"; entry: BalanceAssertion | null; date: string }
  | { kind: "attachment"; entry: Attachment | null; date: string };

/** What a new entry can be, as the dialog offers to switch. */
const ENTRY_KINDS = [
  ["transaction", "Transaction"],
  ["balance", "Balance"],
  ["attachment", "Attachment"],
] as const;

/** The dialog of the entry opened: it saves and deletes on the server,
 * then reports to the page. */
export function EntryDialog({
  opened,
  onSwitch,
  onClose,
  onDone,
  offerUndo,
  symbol,
  known,
  accounts,
  recent,
  issues,
  filterAccount,
}: {
  opened: Opened;
  /** Makes a new entry another kind, on the same date. */
  onSwitch: (opened: Opened) => void;
  onClose: () => void;
  /** After a save (with the entry's name) or a delete (null). */
  onDone: (name: string | null) => void;
  /** Offers to undo a transaction's save: write `before` back, or delete
   * the transaction when it was new. */
  offerUndo: (
    before: Transaction | null,
    saved: Transaction,
    mask: string,
  ) => void;
  /** The currency of new amounts. */
  symbol: string;
  known: readonly Transaction[];
  accounts: readonly Account[];
  recent: readonly string[];
  issues: Map<string, DoctorIssue[]> | undefined;
  /** The account filtered on: a new balance's or attachment's. */
  filterAccount: string;
}) {
  const write = useWriteTransaction();
  const remove = useDeleteTransaction();
  const entries = useLedgerWrites();
  const shared = {
    date: opened.date,
    accounts,
    recent,
    kinds: opened.entry
      ? undefined
      : ENTRY_KINDS.map(([kind, label]) => ({
          label,
          current: opened.kind === kind,
          open: () => {
            onSwitch({ kind, entry: null, date: opened.date });
          },
        })),
    onClose,
  };
  const accountName = (entry: BalanceAssertion | Attachment | null) =>
    entry
      ? (accounts.find((a) => a.name === entry.account)?.account_name ?? "")
      : filterAccount;

  switch (opened.kind) {
    case "transaction": {
      const before = opened.entry;
      return (
        <TransactionDialog
          {...shared}
          entry={before}
          symbol={symbol}
          known={known}
          onSave={async (body, mask) => {
            const saved = await write.mutateAsync({
              body,
              ...(before && {
                update: { name: before.name, etag: before.etag, mask },
              }),
            });
            onDone(saved.name);
            offerUndo(before, saved, mask);
          }}
          onDelete={async () => {
            if (before) await remove.mutateAsync(before);
            onDone(null);
          }}
        />
      );
    }
    case "balance": {
      const before = opened.entry;
      return (
        <BalanceDialog
          {...shared}
          entry={before}
          accountName={accountName(before)}
          issue={before ? issues?.get(before.name)?.[0] : undefined}
          checked={issues !== undefined}
          symbol={symbol}
          onSave={async (body) => {
            const saved = await entries.saveBalance(before, body);
            onDone(saved.name);
          }}
          onDelete={async () => {
            if (before) await entries.deleteBalance(before);
            onDone(null);
          }}
        />
      );
    }
    case "attachment": {
      const before = opened.entry;
      return (
        <AttachmentDialog
          {...shared}
          entry={before}
          accountName={accountName(before)}
          onSave={async (stored, body) => {
            const saved = await entries.saveAttachment(stored, body);
            onDone(saved.name);
            return saved;
          }}
          onUpload={(stored, file) => entries.upload(stored, file)}
          onDelete={async () => {
            if (before) await entries.deleteAttachment(before);
            onDone(null);
          }}
        />
      );
    }
  }
}
