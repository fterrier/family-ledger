import { describe, expect, test } from "vitest";
import {
  addBalanceAssertion,
  addTransaction,
} from "../../testing/mocks/ledger";
import { renderApp, worker } from "../../testing/test-utils";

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

  test("hiding transactions shows every balance at once and stops loading pages", async () => {
    // More than one page: the balance is older than the first page reaches.
    for (let day = 1; day <= 120; day++) {
      const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
      addTransaction(date, `Shop ${String(day)}`, [
        ["Assets:Bank", "-1"],
        ["Expenses:Food", "1"],
      ]);
    }
    addBalanceAssertion("2025-12-31", "Assets:Bank", "1234.5");
    const screen = await renderApp();
    await expect.element(grid(screen).getByText("Shop 120")).toBeVisible();
    await expect.element(screen.getByText("100+ transactions")).toBeVisible();
    const fetched: string[] = [];
    worker.events.on("request:start", ({ request }) => {
      if (new URL(request.url).pathname === "/api/transactions") {
        fetched.push(request.url);
      }
    });

    await show(screen, "Transactions").click();

    // At once: no transaction page is awaited, nor loaded, while hidden.
    expect(grid(screen).getByText("1,234.50").query()).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(fetched).toEqual([]);
    expect(grid(screen).getByText("Shop 120").query()).toBeNull();
    worker.events.removeAllListeners();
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
