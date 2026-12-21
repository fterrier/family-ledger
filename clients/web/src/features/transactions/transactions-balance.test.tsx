import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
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
const activeText = () =>
  document.querySelector('[aria-current="true"]')?.textContent ?? null;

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
  test("the keyboard reaches them, and i stops at failed ones", async () => {
    failedBankBalance();
    const screen = await renderApp();
    await expect.element(balanceRow(screen)).toBeVisible();
    screen.getByRole("grid", { name: "Transactions" }).element().focus();

    await userEvent.keyboard("i");
    expect(activeText()).toBe("Assets:Bank");
    await userEvent.keyboard("{ArrowRight}");
    expect(activeText()).toBe("1,234.50 CHF");
  });

  test("are not edited inline: amounts change only in the edit dialog", async () => {
    failedBankBalance();
    const screen = await renderApp();
    await expect.element(balanceRow(screen)).toBeVisible();
    screen.getByRole("grid", { name: "Transactions" }).element().focus();

    await userEvent.keyboard("i{ArrowRight}{Enter}1");
    await balanceRow(screen).getByText("1,234.50").click();

    expect(document.querySelector("input[aria-label^='Edit']")).toBeNull();
  });
});
