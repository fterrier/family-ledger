import { describe, expect, test } from "vitest";
import {
  addBalanceAssertion,
  addTransaction,
} from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
const show = (screen: Screen, kind: string) =>
  screen
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: kind });

function coopAndBalance() {
  addTransaction("2026-03-02", "Coop", [
    ["Assets:Bank", "-20"],
    ["Expenses:Food", "20"],
  ]);
  addBalanceAssertion("2026-03-01", "Assets:Bank", "1234.5");
}

describe("Showing kinds of entries", () => {
  test("transactions and balances are both shown at first", async () => {
    coopAndBalance();
    const screen = await renderApp();

    await expect.element(grid(screen).getByText("Coop")).toBeVisible();
    await expect.element(grid(screen).getByText("1,234.50")).toBeVisible();
    await expect
      .element(show(screen, "Transactions"))
      .toHaveAttribute("aria-pressed", "true");
    await expect
      .element(show(screen, "Balances"))
      .toHaveAttribute("aria-pressed", "true");
  });

  test("balances can be hidden", async () => {
    coopAndBalance();
    const screen = await renderApp();

    await show(screen, "Balances").click();

    await expect
      .element(grid(screen).getByText("1,234.50"))
      .not.toBeInTheDocument();
    await expect.element(grid(screen).getByText("Coop")).toBeVisible();
  });

  test("only balances: transactions are hidden", async () => {
    coopAndBalance();
    const screen = await renderApp();

    await show(screen, "Transactions").click();

    await expect.element(grid(screen).getByText("1,234.50")).toBeVisible();
    await expect
      .element(grid(screen).getByText("Coop"))
      .not.toBeInTheDocument();
  });

  test("the choice comes from the URL", async () => {
    coopAndBalance();
    const screen = await renderApp({ url: "/?show=balances" });

    await expect.element(grid(screen).getByText("1,234.50")).toBeVisible();
    expect(grid(screen).getByText("Coop").query()).toBeNull();
    await expect
      .element(show(screen, "Transactions"))
      .toHaveAttribute("aria-pressed", "false");
  });

  test("the last kind shown cannot be hidden", async () => {
    coopAndBalance();
    const screen = await renderApp({ url: "/?show=balances" });

    await show(screen, "Balances").click();

    await expect
      .element(show(screen, "Balances"))
      .toHaveAttribute("aria-pressed", "true");
    await expect.element(grid(screen).getByText("1,234.50")).toBeVisible();
  });
});
