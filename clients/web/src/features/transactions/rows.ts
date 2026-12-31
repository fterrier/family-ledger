import type { components } from "../../lib/api-schema";

export type Transaction = components["schemas"]["TransactionResource"];
export type Posting = components["schemas"]["PostingPayload"];
export type BalanceAssertion =
  components["schemas"]["BalanceAssertionResource"];
export type Attachment = components["schemas"]["AttachmentResource"];

type Base = { key: string; transaction: Transaction; band: boolean };

/** A journal line: a transaction header, one of its postings, the line
 * asking how much to split off a posting, a balance assertion or an
 * attachment. `band` alternates per transaction. */
export type Row =
  | (Base & { kind: "transaction" })
  | (Base & { kind: "posting"; index: number; posting: Posting })
  | (Base & { kind: "split"; index: number; posting: Posting })
  | { kind: "balance"; key: string; assertion: BalanceAssertion }
  | { kind: "attachment"; key: string; attachment: Attachment };

/** The entry a line shows, with its date. */
export type Entry =
  | { kind: "transaction"; entry: Transaction; date: string }
  | { kind: "balance"; entry: BalanceAssertion; date: string }
  | { kind: "attachment"; entry: Attachment; date: string };

export const entryOf = (row: Row): Entry =>
  row.kind === "balance"
    ? {
        kind: "balance",
        entry: row.assertion,
        date: row.assertion.assertion_date,
      }
    : row.kind === "attachment"
      ? {
          kind: "attachment",
          entry: row.attachment,
          date: row.attachment.attachment_date,
        }
      : {
          kind: "transaction",
          entry: row.transaction,
          date: row.transaction.transaction_date,
        };

type Dated = Extract<Row, { kind: "balance" | "attachment" }>;

/**
 * Journal lines, newest first. Balance assertions and attachments follow the
 * transactions of their own date (an assertion checks the start of its day),
 * assertions first. Those older than every loaded transaction wait until the
 * last page is in (`complete`). An entry in `at` takes the place of that
 * date instead of its own (an edited one stays where it was).
 */
export function journalRows(
  transactions: Transaction[],
  /** The posting being split, if any. */
  splitting: { name: string; index: number } | null,
  {
    balances = [],
    attachments = [],
    complete = true,
    at = new Map(),
  }: {
    balances?: BalanceAssertion[];
    attachments?: Attachment[];
    complete?: boolean;
    at?: ReadonlyMap<string, string>;
  } = {},
): Row[] {
  const placeOf = ({ entry, date }: Entry) => at.get(entry.name) ?? date;
  const dateOf = (row: Dated) => placeOf(entryOf(row));
  const pending: Dated[] = [
    ...balances.map((assertion): Dated => ({
      kind: "balance",
      key: assertion.name,
      assertion,
    })),
    ...attachments.map((attachment): Dated => ({
      kind: "attachment",
      key: attachment.name,
      attachment,
    })),
    // A stable sort: on the same date, assertions stay first.
  ].sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const rows: Row[] = [];
  const flushNewerThan = (date: string | null) => {
    while (pending[0] && (date === null || dateOf(pending[0]) > date)) {
      const row = pending.shift();
      if (row) rows.push(row);
    }
  };

  transactions.forEach((transaction, i) => {
    flushNewerThan(
      placeOf({
        kind: "transaction",
        entry: transaction,
        date: transaction.transaction_date,
      }),
    );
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
      if (splitting?.name === name && splitting.index === index) {
        rows.push({
          ...base,
          kind: "split",
          key: `${name}#${String(index)}:split`,
          index,
          posting,
        });
      }
    });
  });
  if (complete) flushNewerThan(null);
  return rows;
}

/** Rows that belong to a transaction (not balances or attachments). */
export type TxRow = Exclude<Row, { kind: "balance" | "attachment" }>;
export const isTxRow = (row: Row | null | undefined): row is TxRow =>
  row != null && "transaction" in row;

/** A transaction as messages name it: "Coop · 2026-03-01". */
export const describe = (t: Transaction) =>
  `${t.payee ?? "(no payee)"} · ${t.transaction_date}`;
