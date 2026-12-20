import { VERSION } from "../../testing/version";
import { describe, expect, test } from "vitest";
import { applyEdit, isActiveOn, toUpdateBody } from "./edit";
import type { Transaction } from "./rows";

const chf = (amount: string) => ({ amount, symbol: "CHF" });

const transaction: Transaction = {
  name: "transactions/t1",
  transaction_date: "2026-03-01",
  payee: "Migros",
  narration: "Groceries",
  etag: '"7"',
  update_time: VERSION.update_time,
  tags: ["food"],
  postings: [
    {
      account: "accounts/bank",
      account_name: "Assets:Bank",
      units: chf("-84.25"),
      weight: chf("-84.25"),
    },
    {
      account: null,
      account_name: null,
      units: chf("84.25"),
      weight: chf("84.25"),
      narration: "unassigned",
    },
  ],
};

describe("applyEdit", () => {
  test("payee and narration edits touch only that field", () => {
    expect(applyEdit(transaction, { kind: "payee", value: "Coop" })).toEqual({
      transaction: { ...transaction, payee: "Coop" },
      mask: "payee",
    });
    expect(
      applyEdit(transaction, { kind: "narration", value: "" }).transaction
        .narration,
    ).toBeNull();
  });

  test("an account edit assigns the posting and masks postings", () => {
    const { transaction: edited, mask } = applyEdit(transaction, {
      kind: "account",
      postingIndex: 1,
      account: { name: "accounts/food", account_name: "Expenses:Food" },
    });

    expect(mask).toBe("postings");
    expect(edited.postings[1]).toMatchObject({
      account: "accounts/food",
      account_name: "Expenses:Food",
      units: chf("84.25"),
    });
    expect(transaction.postings[1]?.account).toBeNull(); // not mutated
  });

  test("an amount edit changes the posting's units", () => {
    const { transaction: edited, mask } = applyEdit(transaction, {
      kind: "amount",
      postingIndex: 1,
      amount: "50",
    });

    expect(mask).toBe("postings");
    expect(edited.postings[1]?.units).toEqual(chf("50"));
  });
});

describe("adding and removing postings", () => {
  test("removing a posting drops it", () => {
    const { transaction: edited, mask } = applyEdit(transaction, {
      kind: "remove",
      postingIndex: 0,
    });

    expect(mask).toBe("postings");
    expect(edited.postings.map((p) => p.account_name)).toEqual([null]);
  });

  test("adding a posting appends it", () => {
    const { transaction: edited, mask } = applyEdit(transaction, {
      kind: "add",
      account: { name: "accounts/food", account_name: "Expenses:Food" },
      units: chf("5"),
    });

    expect(mask).toBe("postings");
    expect(edited.postings.at(-1)).toEqual({
      account: "accounts/food",
      account_name: "Expenses:Food",
      units: chf("5"),
    });
  });
});

describe("toUpdateBody", () => {
  test("sends the stored fields and etag, without read-only and unassigned postings", () => {
    const assigned = applyEdit(transaction, {
      kind: "account",
      postingIndex: 1,
      account: { name: "accounts/food", account_name: "Expenses:Food" },
    }).transaction;

    expect(toUpdateBody(assigned)).toEqual({
      etag: '"7"',
      transaction_date: "2026-03-01",
      payee: "Migros",
      narration: "Groceries",
      tags: ["food"],
      postings: [
        { account: "accounts/bank", units: chf("-84.25") },
        {
          account: "accounts/food",
          units: chf("84.25"),
          narration: "unassigned",
        },
      ],
    });
  });

  test("drops still-unassigned postings so the server re-fills the remainder", () => {
    expect(toUpdateBody(transaction).postings).toEqual([
      { account: "accounts/bank", units: chf("-84.25") },
    ]);
  });
});

describe("isActiveOn", () => {
  const account = {
    ...VERSION,
    name: "accounts/a",
    account_name: "Expenses:Food",
    effective_start_date: "2026-01-01",
    effective_end_date: "2026-12-31",
  };

  test("includes both ends of the effective range", () => {
    expect(isActiveOn(account, "2026-01-01")).toBe(true);
    expect(isActiveOn(account, "2026-12-31")).toBe(true);
    expect(isActiveOn(account, "2025-12-31")).toBe(false);
    expect(isActiveOn(account, "2027-01-01")).toBe(false);
  });

  test("an open-ended account stays active", () => {
    expect(
      isActiveOn({ ...account, effective_end_date: null }, "2099-01-01"),
    ).toBe(true);
  });
});
