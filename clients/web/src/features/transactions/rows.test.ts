import { describe, expect, test } from "vitest";
import type { components } from "../../lib/api-schema";
import { toRows } from "./rows";

type Transaction = components["schemas"]["TransactionResource"];
type Posting = components["schemas"]["PostingPayload"];

const money = (amount: string, symbol = "CHF") => ({ amount, symbol });

function posting(
  account_name: string | null,
  amount: string,
  symbol = "CHF",
  extra: Partial<Posting> = {},
): Posting {
  return {
    account: account_name && `accounts/${account_name}`,
    account_name,
    units: money(amount, symbol),
    weight: money(amount, symbol),
    ...extra,
  };
}

function txn(
  postings: Posting[],
  extra: Partial<Transaction> = {},
): Transaction {
  return {
    name: "transactions/t1",
    transaction_date: "2026-03-01",
    payee: "Migros",
    narration: "Groceries",
    update_time: 1,
    postings,
    ...extra,
  };
}

const display = (t: Transaction) =>
  toRows(t).map(({ source, destination, amount, symbol }) => ({
    source,
    destination,
    amount,
    symbol,
  }));

describe("toRows", () => {
  test("a simple expense is one row from the source to the destination", () => {
    const rows = toRows(
      txn([
        posting("Assets:Bank", "-84.25"),
        posting("Expenses:Food", "84.25"),
      ]),
    );

    expect(rows).toEqual([
      expect.objectContaining({
        key: "transactions/t1#1",
        postingIndex: 1,
        first: true,
        date: "2026-03-01",
        payee: "Migros",
        narration: "Groceries",
        source: "Assets:Bank",
        destination: "Expenses:Food",
        amount: "84.25",
        symbol: "CHF",
        hasCostPrice: false,
      }),
    ]);
  });

  test("a split payment has one row per destination; only the first is marked first", () => {
    const rows = toRows(
      txn([
        posting("Assets:Bank", "-84.25"),
        posting("Expenses:Food", "50"),
        posting("Expenses:Household", "34.25"),
      ]),
    );

    expect(rows.map((r) => [r.destination, r.amount, r.first])).toEqual([
      ["Expenses:Food", "50", true],
      ["Expenses:Household", "34.25", false],
    ]);
  });

  test("an unassigned posting is a row with no destination", () => {
    expect(
      display(txn([posting("Assets:Bank", "-20"), posting(null, "20")])),
    ).toEqual([
      { source: "Assets:Bank", destination: null, amount: "20", symbol: "CHF" },
    ]);
  });

  test("an FX conversion groups by weight symbol; a lone source still gets a row", () => {
    expect(
      display(
        txn([
          posting("Assets:Bank:CHF", "-900", "CHF"),
          posting("Assets:Bank:USD", "1000", "USD"),
        ]),
      ),
    ).toEqual([
      {
        source: "Assets:Bank:CHF",
        destination: null,
        amount: null,
        symbol: "CHF",
      },
      {
        source: "Assets:Bank:USD",
        destination: null,
        amount: null,
        symbol: "USD",
      },
    ]);
  });

  test("cost/price postings show their weight and flag the transaction", () => {
    const rows = toRows(
      txn([
        posting("Assets:Bank", "-1000"),
        posting("Assets:Broker:VTI", "5", "VTI", {
          cost: money("200"),
          weight: money("1000"),
        }),
      ]),
    );

    expect(rows).toEqual([
      expect.objectContaining({
        destination: "Assets:Broker:VTI",
        amount: "1000",
        symbol: "CHF",
        hasCostPrice: true,
      }),
    ]);
  });

  test("a posting narration overrides the transaction narration on its row", () => {
    const rows = toRows(
      txn([
        posting("Assets:Bank", "-84.25"),
        posting("Expenses:Food", "50", "CHF", { narration: "Bread" }),
        posting("Expenses:Household", "34.25"),
      ]),
    );

    expect(rows.map((r) => r.narration)).toEqual(["Bread", "Groceries"]);
  });

  test("a transaction without postings still shows one empty row", () => {
    expect(display(txn([]))).toEqual([
      { source: null, destination: null, amount: null, symbol: null },
    ]);
  });
});
