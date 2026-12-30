import { describe, expect, test } from "vitest";
import {
  addBalanceAssertion,
  addTransaction,
  ledger,
} from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const balanceRow = (screen: Screen) =>
  screen
    .getByRole("grid", { name: "Transactions" })
    .getByRole("row", { name: /Balance/ });

function failedBankBalance() {
  addTransaction("2026-03-02", "Coop", [
    ["Assets:Bank", "-20"],
    [null, "20"],
  ]);
  addBalanceAssertion("2026-03-01", "Assets:Bank", "1234.5");
  ledger.issues = [
    {
      target: "balanceAssertions/bal_1",
      code: "balance_assertion_failed",
      severity: "error",
      message: "Balance assertion not satisfied.",
    },
  ];
}

describe("Balance assertions in the journal", () => {
  test("are not edited inline: amounts change only in the edit dialog", async () => {
    failedBankBalance();
    const screen = await renderApp();
    await expect.element(balanceRow(screen)).toBeVisible();
    await balanceRow(screen).getByText("1,234.50").click();
    await balanceRow(screen).getByText("Assets:Bank").click();

    expect(document.querySelector("input[aria-label^='Edit']")).toBeNull();
  });
});
