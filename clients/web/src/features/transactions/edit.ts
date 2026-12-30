import type { components } from "../../lib/api-schema";
import type { AccountOptions } from "./account-picker";
import { AMOUNT } from "./format";
import type { Posting, TxRow, Transaction } from "./rows";

type Schemas = components["schemas"];
/** A field of a journal line, edited in place. */
export type Field = "payee" | "narration" | "account";

export type Account = Schemas["AccountResource"];

/** The edits made in the journal: none changes an amount (those go
 * through the edit dialog). */
export type Edit =
  | { kind: "payee"; value: string }
  | { kind: "narration"; value: string }
  | { kind: "posting-narration"; postingIndex: number; value: string }
  | {
      kind: "account";
      postingIndex: number;
      account: Pick<Account, "name" | "account_name">;
    };

/** The optimistic transaction after `edit`, and the PATCH update_mask for it. */
export function applyEdit(
  transaction: Transaction,
  edit: Edit,
): { transaction: Transaction; mask: string } {
  if (edit.kind === "payee" || edit.kind === "narration") {
    return {
      transaction: { ...transaction, [edit.kind]: edit.value || null },
      mask: edit.kind,
    };
  }
  const postings = transaction.postings.map((p, i) => {
    if (i !== edit.postingIndex) return p;
    return edit.kind === "account"
      ? {
          ...p,
          account: edit.account.name,
          account_name: edit.account.account_name,
        }
      : { ...p, narration: edit.value || null };
  });
  return { transaction: { ...transaction, postings }, mask: "postings" };
}

/** PATCH body: the transaction as stored (the server ignores its output-only
 * fields), without unassigned postings: the server re-fills whatever
 * remainder is still unassigned. */
export const toUpdateBody = (transaction: Transaction): Transaction => ({
  ...transaction,
  postings: transaction.postings.filter((p) => p.account),
});

/** Effective dates are inclusive at both ends, as in the backend's doctor. */
export const isActiveOn = (account: Account, date: string): boolean =>
  account.effective_start_date <= date &&
  (!account.effective_end_date || date <= account.effective_end_date);

/** The picker's accounts for an entry dated `date` (all open without one). */
export function accountOptionsFor(
  accounts: readonly Account[],
  date: string | undefined,
  recent: readonly string[],
): AccountOptions {
  const open: string[] = [];
  const closed: string[] = [];
  for (const a of accounts) {
    (!date || isActiveOn(a, date) ? open : closed).push(a.account_name);
  }
  return { open, closed, recent };
}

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

/** Turns a committed value into an edit, or an error message. Only light
 * sanity checks here; the server validates everything else. */
export function toEdit(
  row: TxRow,
  field: Field,
  value: string,
  accounts: readonly Account[],
): Edit | Error | null {
  const { transaction } = row;
  if (row.kind === "transaction") {
    if (field !== "payee" && field !== "narration") return null;
    return value === (transaction[field] ?? "") ? null : { kind: field, value };
  }
  if (row.kind !== "posting") return null;
  const postingIndex = row.index;
  if (field === "narration") {
    return value === (row.posting.narration ?? "")
      ? null
      : { kind: "posting-narration", postingIndex, value };
  }
  if (field !== "account" || value === (row.posting.account_name ?? "")) {
    return null;
  }
  const account = findAccount(accounts, value);
  return account instanceof Error
    ? account
    : { kind: "account", postingIndex, account };
}

/** The amount to split off a posting, signed like it (only its size is
 * typed), or an error when it isn't a number. The server checks the rest. */
export function toSplitAmount(posting: Posting, value: string): string | Error {
  const size = value.trim().replace(/^-/, "");
  if (!AMOUNT.test(size)) {
    return new Error(`Enter an amount to split off, like 30, not "${value}".`);
  }
  return posting.units.amount.startsWith("-") ? `-${size}` : size;
}
