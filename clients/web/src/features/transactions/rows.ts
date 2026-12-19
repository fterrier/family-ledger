import type { components } from "../../lib/api-schema";

export type Transaction = components["schemas"]["TransactionResource"];
export type Posting = components["schemas"]["PostingPayload"];
export type BalanceAssertion =
  components["schemas"]["BalanceAssertionResource"];

type Base = { key: string; transaction: Transaction; band: boolean };

/** A journal line: a transaction header, one of its postings, the draft of a
 * posting being added, or a balance assertion. `band` alternates per
 * transaction. */
export type Row =
  | (Base & { kind: "transaction" })
  | (Base & { kind: "posting"; index: number; posting: Posting })
  | (Base & { kind: "draft" })
  | { kind: "balance"; key: string; assertion: BalanceAssertion };

/**
 * Journal lines, newest first. A balance assertion checks the start of its
 * day, so it follows the transactions of its own date. Assertions older than
 * every loaded transaction wait until the last page is in (`complete`).
 */
export function journalRows(
  transactions: Transaction[],
  addingTo: string | null,
  {
    balances = [],
    complete = true,
  }: { balances?: BalanceAssertion[]; complete?: boolean } = {},
): Row[] {
  const pending = balances.toSorted((a, b) =>
    b.assertion_date.localeCompare(a.assertion_date),
  );
  const rows: Row[] = [];
  const flushNewerThan = (date: string | null) => {
    while (pending[0] && (date === null || pending[0].assertion_date > date)) {
      const assertion = pending.shift();
      if (assertion)
        rows.push({ kind: "balance", key: assertion.name, assertion });
    }
  };

  transactions.forEach((transaction, i) => {
    flushNewerThan(transaction.transaction_date);
    const base = { transaction, band: i % 2 === 1 };
    const { name } = transaction;
    rows.push({ ...base, kind: "transaction", key: name });
    transaction.postings.forEach((posting, index) => {
      rows.push({
        ...base,
        kind: "posting",
        key: `${name}#${String(index)}`,
        index,
        posting,
      });
    });
    if (addingTo === name)
      rows.push({ ...base, kind: "draft", key: `${name}#new` });
  });
  if (complete) flushNewerThan(null);
  return rows;
}
