import { VERSION } from "../../testing/version";
import { describe, expect, test } from "vitest";
import { matchesFilters, toListQuery } from "./filter";
import type { Transaction } from "./rows";

describe("toListQuery", () => {
  test("no filters lists everything, newest first", () => {
    expect(toListQuery({})).toEqual({ order_by: "transaction_date desc" });
  });

  test("date range", () => {
    expect(
      toListQuery({ from_date: "2026-01-01", to_date: "2026-12-31" }).filter,
    ).toBe(
      'transaction_date >= "2026-01-01" AND transaction_date <= "2026-12-31"',
    );
  });

  test("account subtree or currency alone", () => {
    expect(toListQuery({ account_name: "Expenses:Food" }).filter).toBe(
      'postings.account_name:"Expenses:Food"',
    );
    expect(toListQuery({ currency: "EUR" }).filter).toBe(
      'postings.units.symbol:"EUR"',
    );
  });

  test("account and currency must match the same posting", () => {
    expect(
      toListQuery({ account_name: "Assets:Broker", currency: "USD" }).filter,
    ).toBe('postings:(account_name:"Assets:Broker" AND units.symbol = "USD")');
  });

  test("unassigned postings", () => {
    expect(toListQuery({ unassigned: "1" }).filter).toBe(
      "has_unassigned_postings()",
    );
  });

  test("quotes and backslashes in values are escaped", () => {
    expect(toListQuery({ account_name: 'A"B\\C' }).filter).toBe(
      'postings.account_name:"A\\"B\\\\C"',
    );
  });
});

describe("toListQuery and the issues view", () => {
  test("the issues toggle is not an API filter", () => {
    expect(toListQuery({ issues: "1" })).toEqual({
      order_by: "transaction_date desc",
    });
  });
});

describe("matchesFilters", () => {
  const posting = (account_name: string | null, symbol = "CHF") => ({
    account: account_name && `accounts/${account_name}`,
    account_name,
    units: { amount: "1", symbol },
  });
  const transaction = (
    transaction_date: string,
    postings: ReturnType<typeof posting>[],
  ): Transaction => ({
    name: "transactions/t",
    ...VERSION,
    transaction_date,
    tags: [],
    postings,
  });
  const coop = transaction("2026-03-01", [
    posting("Assets:Broker", "CHF"),
    posting("Assets:Cash", "USD"),
    posting(null),
  ]);

  test("no filters match everything", () => {
    expect(matchesFilters(coop, {})).toBe(true);
  });

  test("dates are inclusive", () => {
    expect(matchesFilters(coop, { from_date: "2026-03-01" })).toBe(true);
    expect(matchesFilters(coop, { to_date: "2026-03-01" })).toBe(true);
    expect(matchesFilters(coop, { from_date: "2026-03-02" })).toBe(false);
    expect(matchesFilters(coop, { to_date: "2026-02-28" })).toBe(false);
  });

  test("account subtree, currency and both on the same posting", () => {
    expect(matchesFilters(coop, { account_name: "Assets" })).toBe(true);
    expect(matchesFilters(coop, { account_name: "Asset" })).toBe(false);
    expect(matchesFilters(coop, { currency: "USD" })).toBe(true);
    expect(
      matchesFilters(coop, { account_name: "Assets:Broker", currency: "USD" }),
    ).toBe(false);
  });

  test("unassigned postings", () => {
    expect(matchesFilters(coop, { unassigned: "1" })).toBe(true);
    const assigned = transaction("2026-03-01", [posting("Assets:Bank")]);
    expect(matchesFilters(assigned, { unassigned: "1" })).toBe(false);
  });
});
