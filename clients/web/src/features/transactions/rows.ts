import type { components } from "../../lib/api-schema";

export type Transaction = components["schemas"]["TransactionResource"];
export type Posting = components["schemas"]["PostingPayload"];

type Base = { key: string; transaction: Transaction; band: boolean };

/** A journal line: a transaction header, one of its postings, or the draft of
 * a posting being added to it. `band` alternates per transaction. */
export type Row =
  | (Base & { kind: "transaction" })
  | (Base & { kind: "posting"; index: number; posting: Posting })
  | (Base & { kind: "draft" });

export function journalRows(
  transactions: Transaction[],
  addingTo: string | null,
): Row[] {
  return transactions.flatMap((transaction, i) => {
    const base = { transaction, band: i % 2 === 1 };
    const { name } = transaction;
    return [
      { ...base, kind: "transaction" as const, key: name },
      ...transaction.postings.map((posting, index) => ({
        ...base,
        kind: "posting" as const,
        key: `${name}#${String(index)}`,
        index,
        posting,
      })),
      ...(addingTo === name
        ? [{ ...base, kind: "draft" as const, key: `${name}#new` }]
        : []),
    ];
  });
}
