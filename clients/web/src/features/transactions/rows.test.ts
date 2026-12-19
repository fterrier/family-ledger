import { describe, expect, test } from "vitest";
import { journalRows, type Transaction } from "./rows";

const chf = (amount: string) => ({ amount, symbol: "CHF" });

const txn = (name: string, accounts: (string | null)[]): Transaction => ({
  name,
  transaction_date: "2026-03-01",
  payee: "Migros",
  update_time: 1,
  postings: accounts.map((account_name, i) => ({
    account: account_name && `accounts/${account_name}`,
    account_name,
    units: chf(i === 0 ? "-10" : "10"),
  })),
});

const shape = (rows: ReturnType<typeof journalRows>) =>
  rows.map((r) => [r.kind, r.kind === "posting" ? r.index : null, r.band]);

describe("journalRows", () => {
  test("each transaction is a header line followed by its postings in order", () => {
    const rows = journalRows(
      [
        txn("t/1", ["Assets:Bank", "Expenses:Food"]),
        txn("t/2", ["Assets:Bank", null]),
      ],
      null,
    );

    expect(shape(rows)).toEqual([
      ["transaction", null, false],
      ["posting", 0, false],
      ["posting", 1, false],
      ["transaction", null, true],
      ["posting", 0, true],
      ["posting", 1, true],
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  test("a draft line follows the postings of the transaction being added to", () => {
    const rows = journalRows(
      [
        txn("t/1", ["Assets:Bank", "Expenses:Food"]),
        txn("t/2", ["Assets:Bank"]),
      ],
      "t/1",
    );

    expect(shape(rows).slice(0, 4)).toEqual([
      ["transaction", null, false],
      ["posting", 0, false],
      ["posting", 1, false],
      ["draft", null, false],
    ]);
  });
});
