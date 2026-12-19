import { describe, expect, test } from "vitest";
import { toListQuery } from "./filter";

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
