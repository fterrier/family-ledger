import { VERSION } from "../../testing/version";
import { describe, expect, test } from "vitest";
import { type Cursor, fieldAt, findNext, moveCursor } from "./cursor";
import { journalRows, type Transaction } from "./rows";

const txn = (name: string, accounts: (string | null)[]): Transaction => ({
  name,
  transaction_date: "2026-03-01",
  payee: "Migros",
  ...VERSION,
  postings: accounts.map((account_name) => ({
    account: account_name && `accounts/${account_name}`,
    account_name,
    units: { amount: "1", symbol: "CHF" },
  })),
});

// t/1 header, t/1#0, t/1#1, t/2 header, t/2#0, t/2#1, then balance b/1 (it
// follows the transactions of its date)
const rows = journalRows(
  [
    txn("t/1", ["Assets:Bank", "Expenses:Food"]),
    txn("t/2", ["Assets:Bank", null]),
  ],
  null,
  {
    balances: [
      {
        ...VERSION,
        name: "b/1",
        account: "accounts/Assets:Bank",
        assertion_date: "2026-03-01",
        amount: { amount: "1", symbol: "CHF" },
      },
    ],
  },
);
const at = (key: string, column: 0 | 1): Cursor => ({ key, column });

describe("fieldAt", () => {
  test("headers and postings: description and narration; balances: account and amount", () => {
    expect(fieldAt(rows[0], 0)).toBe("payee");
    expect(fieldAt(rows[0], 1)).toBe("narration");
    expect(fieldAt(rows[1], 0)).toBe("account");
    expect(fieldAt(rows[1], 1)).toBe("narration");
    // Unassigned postings have only their account.
    const unassigned = rows.find(
      (r) => r.kind === "posting" && !r.posting.account,
    );
    expect(fieldAt(unassigned, 1)).toBe("account");
    const balance = rows.find((r) => r.kind === "balance");
    expect(fieldAt(balance, 0)).toBe("account");
    expect(fieldAt(balance, 1)).toBe("amount");
  });
});

describe("moveCursor", () => {
  test("starts on the first cell", () => {
    expect(moveCursor(rows, null, "down")).toEqual(at("t/1", 0));
    expect(moveCursor(rows, null, "next")).toEqual(at("t/1", 0));
  });

  test("up and down keep the column, through balance lines", () => {
    expect(moveCursor(rows, at("t/1#1", 1), "down")).toEqual(at("t/2", 1));
    expect(moveCursor(rows, at("t/2#1", 1), "down")).toEqual(at("b/1", 1));
    expect(moveCursor(rows, at("b/1", 0), "up")).toEqual(at("t/2#1", 0));
  });

  test("stops at the ends", () => {
    expect(moveCursor(rows, at("t/1", 0), "up")).toEqual(at("t/1", 0));
    expect(moveCursor(rows, at("b/1", 0), "down")).toEqual(at("b/1", 0));
  });

  test("left and right switch columns", () => {
    expect(moveCursor(rows, at("t/1#0", 0), "right")).toEqual(at("t/1#0", 1));
    expect(moveCursor(rows, at("t/1#0", 1), "right")).toEqual(at("t/1#0", 1));
    expect(moveCursor(rows, at("t/1#0", 1), "left")).toEqual(at("t/1#0", 0));
  });

  test("next and prev walk the cells in reading order", () => {
    expect(moveCursor(rows, at("t/1", 0), "next")).toEqual(at("t/1", 1));
    expect(moveCursor(rows, at("t/1", 1), "next")).toEqual(at("t/1#0", 0));
    expect(moveCursor(rows, at("t/1#0", 0), "prev")).toEqual(at("t/1", 1));
    expect(moveCursor(rows, at("t/1#1", 1), "next")).toEqual(at("t/2", 0));
    expect(moveCursor(rows, at("t/2#1", 1), "next")).toEqual(at("b/1", 0));
  });

  test("a cursor whose row is gone restarts at the top", () => {
    expect(moveCursor(rows, at("gone", 0), "down")).toEqual(at("t/1", 0));
  });
});

describe("findNext", () => {
  const unassigned = (r: (typeof rows)[number]) =>
    r.kind === "posting" && !r.posting.account;

  test("finds the next matching row after the cursor", () => {
    expect(findNext(rows, null, unassigned)).toEqual(at("t/2#1", 0));
    expect(findNext(rows, at("t/1", 1), unassigned)).toEqual(at("t/2#1", 0));
  });

  test("wraps around to the top", () => {
    expect(findNext(rows, at("t/2#1", 0), unassigned)).toEqual(at("t/2#1", 0));
    expect(
      findNext(rows, at("t/2", 0), (r) => r.kind === "transaction"),
    ).toEqual(at("t/1", 0));
  });

  test("returns null when nothing matches", () => {
    expect(findNext(rows, null, () => false)).toBeNull();
  });
});
