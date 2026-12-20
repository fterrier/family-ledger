import { describe, expect, test } from "vitest";
import { fuzzyMatch, rankAccounts } from "./fuzzy";

const names = (query: string, all: string[], recent: string[] = []) =>
  rankAccounts(query, all, recent).map((m) => m.name);

describe("fuzzyMatch", () => {
  test("each word matches, in order, case-insensitively", () => {
    expect(fuzzyMatch("food groc", "Expenses:Food:Groceries")).not.toBeNull();
    expect(fuzzyMatch("zkb chk", "Assets:Liquid:ZKB:Checking")).not.toBeNull();
    expect(fuzzyMatch("groc food", "Expenses:Food:Groceries")).toBeNull();
    expect(fuzzyMatch("xyz", "Expenses:Food")).toBeNull();
  });

  test("letters can start consecutive parts of the name: exfo", () => {
    expect(fuzzyMatch("exfo", "Expenses:Food")?.positions).toEqual([
      0, 1, 9, 10,
    ]);
  });

  test("reports the matched positions for highlighting", () => {
    expect(fuzzyMatch("food", "Expenses:Food")?.positions).toEqual([
      9, 10, 11, 12,
    ]);
  });
});

describe("rankAccounts", () => {
  const all = [
    "Expenses:Seafood",
    "Expenses:Food:Groceries",
    "Expenses:Food",
    "Expenses:Car",
    "Assets:Liquid:ZKB:Checking",
  ];

  test("whole-segment matches beat scattered ones; the leaf counts most", () => {
    expect(names("food", all)).toEqual([
      "Expenses:Food",
      "Expenses:Food:Groceries",
      "Expenses:Seafood",
    ]);
  });

  test("part-prefix matches beat scattered letters, even recent ones", () => {
    expect(names("exfo", all, ["Expenses:Seafood"])[0]).toBe("Expenses:Food");
    expect(names("exfogr", all)).toEqual(["Expenses:Food:Groceries"]);
  });

  test("an exact name comes first", () => {
    expect(names("expenses:food:groceries", all)[0]).toBe(
      "Expenses:Food:Groceries",
    );
  });

  test("recently used accounts rank higher among similar matches", () => {
    expect(names("food", all, ["Expenses:Food:Groceries"])[0]).toBe(
      "Expenses:Food:Groceries",
    );
  });

  test("an empty query lists recent accounts, then the rest alphabetically", () => {
    expect(names("", all, ["Expenses:Car"])).toEqual([
      "Expenses:Car",
      "Assets:Liquid:ZKB:Checking",
      "Expenses:Food",
      "Expenses:Food:Groceries",
      "Expenses:Seafood",
    ]);
  });

  test("results are capped", () => {
    const many = Array.from({ length: 80 }, (_, i) => `Expenses:A${String(i)}`);
    expect(rankAccounts("a", many)).toHaveLength(50);
  });
});
