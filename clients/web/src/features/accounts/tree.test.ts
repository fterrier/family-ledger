import { describe, expect, test } from "vitest";
import type { Account } from "../transactions/edit";
import { accountTree } from "./tree";

const account = (account_name: string): Account => ({
  name: `accounts/${account_name}`,
  account_name,
  effective_start_date: "2000-01-01",
  etag: '"1"',
  update_time: "2026-01-01T00:00:00Z",
});

describe("accountTree", () => {
  test("lists each account under its parent, parents that are no account included", () => {
    const rows = accountTree(
      [
        "Expenses:Food:Groceries",
        "Assets:Bank",
        "Expenses:Food",
        "Expenses:Rent",
      ].map(account),
    );

    expect(
      rows.map((r) => [r.label, r.depth, r.account?.account_name ?? null]),
    ).toEqual([
      ["Assets", 0, null],
      ["Bank", 1, "Assets:Bank"],
      ["Expenses", 0, null],
      ["Food", 1, "Expenses:Food"],
      ["Groceries", 2, "Expenses:Food:Groceries"],
      ["Rent", 1, "Expenses:Rent"],
    ]);
  });

  test("orders by path segment, so a parent comes before a sibling that shares its prefix", () => {
    const rows = accountTree(
      ["Assets:Bank-Old", "Assets:Bank:Savings"].map(account),
    );

    expect(rows.map((r) => r.path)).toEqual([
      "Assets",
      "Assets:Bank",
      "Assets:Bank:Savings",
      "Assets:Bank-Old",
    ]);
  });
});
