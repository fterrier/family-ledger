import type { components } from "../../lib/api-schema";

export type Transaction = components["schemas"]["TransactionResource"];

/** One grid row: a source → destination allocation within a transaction. */
export interface Row {
  key: string;
  transaction: Transaction;
  /** The destination posting shown on this row; null when the row has none. */
  postingIndex: number | null;
  /** First row of its transaction (rows of one transaction are banded together). */
  first: boolean;
  date: string;
  payee: string;
  narration: string;
  source: string | null;
  /** Destination account name; null means unassigned (uncategorized). */
  destination: string | null;
  amount: string | null;
  symbol: string | null;
  /** Postings carry cost/price: only payee and narration are editable inline. */
  hasCostPrice: boolean;
}

/**
 * Weight-based allocation rows, same as the Sheets client: postings are grouped
 * by weight symbol; in each group the first posting is the source and every
 * other posting is a destination row.
 */
export function toRows(transaction: Transaction): Row[] {
  const { postings } = transaction;
  const hasCostPrice = postings.some((p) => p.cost || p.price);
  const base = {
    transaction,
    date: transaction.transaction_date,
    payee: transaction.payee ?? "",
    hasCostPrice,
  };
  const row = (
    postingIndex: number | null,
    fields: Pick<Row, "source" | "destination" | "amount" | "symbol"> & {
      narration?: string | null | undefined;
    },
  ): Omit<Row, "first"> => ({
    ...base,
    ...fields,
    key: `${transaction.name}#${String(postingIndex ?? fields.symbol)}`,
    postingIndex,
    narration: fields.narration || transaction.narration || "",
  });

  const groups = new Map<string, number[]>();
  postings.forEach((p, i) => {
    const { symbol } = p.weight ?? p.units;
    groups.set(symbol, [...(groups.get(symbol) ?? []), i]);
  });

  const rows: Omit<Row, "first">[] = [];
  for (const [symbol, [sourceIndex = 0, ...destinations]] of groups) {
    const source = postings[sourceIndex]?.account_name ?? null;
    if (destinations.length === 0) {
      rows.push(row(null, { source, destination: null, amount: null, symbol }));
    }
    for (const i of destinations) {
      const p = postings[i];
      if (!p) continue;
      rows.push(
        row(i, {
          source,
          destination: p.account_name ?? null,
          amount: (p.weight ?? p.units).amount,
          symbol,
          narration: p.narration,
        }),
      );
    }
  }
  if (rows.length === 0) {
    rows.push(
      row(null, {
        source: null,
        destination: null,
        amount: null,
        symbol: null,
      }),
    );
  }
  return rows.map((r, i) => ({ ...r, first: i === 0 }));
}
