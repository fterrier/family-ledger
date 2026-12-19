import type { components } from "../../lib/api-schema";
import type { Transaction } from "./rows";

type Schemas = components["schemas"];
export type Account = Schemas["AccountResource"];

export type Edit =
  | { kind: "payee"; value: string }
  | { kind: "narration"; value: string }
  | {
      kind: "account";
      postingIndex: number;
      account: Pick<Account, "name" | "account_name">;
    }
  | { kind: "amount"; postingIndex: number; amount: string };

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
    if (edit.kind === "account") {
      return {
        ...p,
        account: edit.account.name,
        account_name: edit.account.account_name,
      };
    }
    const units = { ...p.units, amount: edit.amount };
    return { ...p, units, weight: units };
  });
  return { transaction: { ...transaction, postings }, mask: "postings" };
}

/** PATCH body: stored fields only. Unassigned postings are left out; the
 * server re-fills whatever remainder is still unassigned. */
export function toUpdateBody(
  transaction: Transaction,
): Schemas["TransactionNormalizeData"] {
  const { name, update_time, postings, ...fields } = transaction;
  return {
    ...fields,
    postings: postings
      .filter((p) => p.account)
      .map(
        ({ account_name, weight, converted_weights, ...posting }) => posting,
      ),
  };
}

/** Effective dates are inclusive at both ends, as in the backend's doctor. */
export const isActiveOn = (account: Account, date: string): boolean =>
  account.effective_start_date <= date &&
  (!account.effective_end_date || date <= account.effective_end_date);
