import { describe, expect, test } from "vitest";
import { fuzzyMatch, rank } from "./fuzzy";

const names = (query: string, all: string[]) =>
  rank(query, all).map((m) => m.name);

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

describe("rank", () => {
  const all = [
    "Assets:Liquid:ZKB:Checking",
    "Expenses:Car",
    "Expenses:Food",
    "Expenses:Food:Groceries",
    "Expenses:Seafood",
  ];

  test("keeps the matches in the list's order: a filter, not a ranking", () => {
    expect(names("food", all)).toEqual([
      "Expenses:Food",
      "Expenses:Food:Groceries",
      "Expenses:Seafood",
    ]);
    expect(names("food", all.toReversed())).toEqual([
      "Expenses:Seafood",
      "Expenses:Food:Groceries",
      "Expenses:Food",
    ]);
    expect(names("exfogr", all)).toEqual(["Expenses:Food:Groceries"]);
  });

  test("an empty query lists every name, however many", () => {
    const many = Array.from({ length: 80 }, (_, i) => `Expenses:A${String(i)}`);
    expect(names("", many)).toEqual(many);
  });
});
