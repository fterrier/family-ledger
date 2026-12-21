import { VERSION } from "../../testing/version";
import { describe, expect, test } from "vitest";
import { journalRows, type Transaction } from "./rows";

const chf = (amount: string) => ({ amount, symbol: "CHF" });

const txn = (name: string, accounts: (string | null)[]): Transaction => ({
  name,
  transaction_date: "2026-03-01",
  payee: "Migros",
  ...VERSION,
  postings: accounts.map((account_name, i) => ({
    account: account_name && `accounts/${account_name}`,
    account_name,
    units: chf(i === 0 ? "-10" : "10"),
  })),
});

const shape = (rows: ReturnType<typeof journalRows>) =>
  rows.map((r) => [
    r.kind,
    r.kind === "posting" || r.kind === "split" ? r.index : null,
    "band" in r ? r.band : null,
  ]);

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

  test("a split line follows the posting being split", () => {
    const rows = journalRows(
      [
        txn("t/1", ["Assets:Bank", "Expenses:Food"]),
        txn("t/2", ["Assets:Bank"]),
      ],
      { name: "t/1", index: 0 },
    );

    expect(shape(rows).slice(0, 4)).toEqual([
      ["transaction", null, false],
      ["posting", 0, false],
      ["split", 0, false],
      ["posting", 1, false],
    ]);
  });
});

describe("journalRows with balance assertions", () => {
  const dated = (name: string, date: string): Transaction => ({
    ...txn(name, ["Assets:Bank"]),
    transaction_date: date,
  });
  const balance = (name: string, assertion_date: string) => ({
    ...VERSION,
    name,
    assertion_date,
    account: "accounts/bank",
    amount: chf("100"),
  });
  const order = (rows: ReturnType<typeof journalRows>) =>
    rows.filter((r) => r.kind !== "posting").map((r) => r.key);

  test("a balance assertion follows the transactions of its date (it checks the start of that day)", () => {
    const rows = journalRows(
      [
        dated("t/1", "2026-03-05"),
        dated("t/2", "2026-03-01"),
        dated("t/3", "2026-02-20"),
      ],
      null,
      { balances: [balance("b/1", "2026-03-01")], complete: true },
    );

    expect(order(rows)).toEqual(["t/1", "t/2", "b/1", "t/3"]);
  });

  test("assertions older than everything loaded wait until the last page is in", () => {
    const transactions = [dated("t/1", "2026-03-05")];
    const balances = [balance("b/1", "2026-01-01")];

    expect(
      order(journalRows(transactions, null, { balances, complete: false })),
    ).toEqual(["t/1"]);
    expect(
      order(journalRows(transactions, null, { balances, complete: true })),
    ).toEqual(["t/1", "b/1"]);
  });

  test("attachments take their place by date too, after the balances of it", () => {
    const attachment = (name: string, attachment_date: string) => ({
      ...VERSION,
      name,
      attachment_date,
      account: "accounts/bank",
      original_filename: "statement.pdf",
      status: "stored",
    });
    const rows = journalRows(
      [dated("t/1", "2026-03-05"), dated("t/2", "2026-03-01")],
      null,
      {
        balances: [balance("b/1", "2026-03-01")],
        attachments: [
          attachment("a/1", "2026-03-01"),
          attachment("a/2", "2026-03-03"),
        ],
        complete: true,
      },
    );

    expect(order(rows)).toEqual(["t/1", "a/2", "t/2", "b/1", "a/1"]);
    expect(rows.find((r) => r.key === "a/1")?.kind).toBe("attachment");
  });
});
