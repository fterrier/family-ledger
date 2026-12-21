import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import {
  addBalanceAssertion,
  addTransaction,
  ledger,
} from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const table = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });

describe("Doctor issues and balance assertions", () => {
  test("a transaction's doctor issues show on its row", async () => {
    const t = addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      ["Expenses:Food", "20"],
    ]);
    ledger.issues = [
      {
        target: t.name,
        code: "account_not_effective",
        severity: "error",
        message: "Account Expenses:Food is not open on 2026-03-01.",
      },
    ];

    const screen = await renderApp();

    await expect
      .element(table(screen).getByRole("row", { name: /Coop/ }))
      .toMatchTextContent(/Expenses:Food is not open on 2026-03-01/);
  });

  test("issues are refreshed after a save", async () => {
    const t = addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      ["Expenses:Food", "20"],
    ]);
    ledger.issues = [
      { target: t.name, code: "x", severity: "error", message: "Broken." },
    ];
    const screen = await renderApp();
    await expect.element(screen.getByText("Broken.")).toBeVisible();

    ledger.issues = [];
    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Enter}");

    await expect.element(screen.getByText("Broken.")).not.toBeInTheDocument();
  });

  test("balance assertions appear in the journal by date", async () => {
    addTransaction("2026-03-05", "March", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);
    addTransaction("2026-02-20", "February", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);
    addBalanceAssertion("2026-03-01", "Assets:Bank", "1234.5");

    const screen = await renderApp();

    const balance = table(screen).getByRole("row", { name: /Balance/ });
    await expect
      .element(balance)
      .toMatchTextContent(/2026-03-01.*Balance.*Assets:Bank.*1,234\.50 CHF/);
    const rows = table(screen).getByRole("row").all();
    const text = rows.map((r) => r.element().textContent);
    const at = (needle: string) => text.findIndex((t) => t.includes(needle));
    expect(at("March")).toBeLessThan(at("Balance"));
    expect(at("Balance")).toBeLessThan(at("February"));
  });

  test("a failed balance assertion shows the actual balance and the difference", async () => {
    const assertion = addBalanceAssertion(
      "2026-03-01",
      "Assets:Bank",
      "1234.5",
    );
    ledger.issues = [
      {
        target: assertion.name,
        code: "balance_assertion_failed",
        severity: "error",
        message: "Balance assertion not satisfied.",
        details: {
          symbol: "CHF",
          asserted_amount: "1234.5",
          actual_amount: "1200",
          diff: "-34.5",
        },
      },
    ];

    const screen = await renderApp();

    await expect
      .element(table(screen).getByRole("row", { name: /Balance/ }))
      .toMatchTextContent(/actual 1,200\.00 CHF.*off by -34\.50/);
  });

  test("balance assertions follow the account and date filters", async () => {
    addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    addBalanceAssertion("2026-03-01", "Liabilities:Card", "-50");
    addBalanceAssertion("2025-03-01", "Assets:Bank", "10");

    const screen = await renderApp({
      url: "/?account_name=Assets&from_date=2026-01-01",
    });

    await expect
      .element(table(screen).getByRole("row", { name: /Balance/ }))
      .toMatchTextContent(/Assets:Bank.*100\.00 CHF/);
    expect(
      table(screen)
        .getByRole("row", { name: /Balance/ })
        .all(),
    ).toHaveLength(1);
  });

  describe("Issues view", () => {
    function seed() {
      addTransaction("2026-03-03", "Fine", [
        ["Assets:Bank", "-1"],
        ["Expenses:Food", "1"],
      ]);
      const broken = addTransaction("2026-03-02", "Broken", [
        ["Assets:Bank", "-2"],
        ["Expenses:Food", "2"],
      ]);
      const old = addTransaction("2025-06-01", "Old", [
        ["Assets:Bank", "-3"],
        ["Expenses:Food", "3"],
      ]);
      addBalanceAssertion("2026-03-04", "Assets:Bank", "10");
      const failed = addBalanceAssertion("2026-03-01", "Assets:Bank", "99");
      ledger.issues = [
        { target: broken.name, code: "x", severity: "error", message: "Bad." },
        { target: old.name, code: "x", severity: "error", message: "Old bad." },
        {
          target: failed.name,
          code: "balance_assertion_failed",
          severity: "error",
          message: "Balance assertion not satisfied.",
          details: { actual_amount: "0", diff: "-99" },
        },
        { code: "ledger_wide", severity: "warning", message: "No target." },
      ];
    }

    test("shows only flagged transactions and failed balance assertions", async () => {
      seed();
      const screen = await renderApp();
      await expect.element(screen.getByText("Fine")).toBeVisible();

      await screen.getByRole("button", { name: /issues/ }).click();

      await expect.element(screen.getByText("Fine")).not.toBeInTheDocument();
      await expect.element(screen.getByText("Broken")).toBeVisible();
      await expect
        .element(screen.getByText("Old", { exact: true }))
        .toBeVisible();
      await expect
        .element(table(screen).getByRole("row", { name: /Balance/ }))
        .toMatchTextContent(/2026-03-01.*99\.00 CHF/);
      await expect
        .element(screen.getByRole("button", { name: /issues/ }))
        .toHaveAttribute("aria-pressed", "true");
    });

    test("is a filter, showing how many entries are flagged", async () => {
      seed();
      const screen = await renderApp();

      await expect
        .element(
          screen
            .getByRole("search", { name: "Filters" })
            .getByRole("button", { name: /issues/ }),
        )
        .toHaveTextContent("3 issues");
    });

    test("combines with the other filters", async () => {
      seed();
      const screen = await renderApp({
        url: "/?issues=1&from_date=2026-01-01",
      });

      await expect.element(screen.getByText("Broken")).toBeVisible();
      await expect
        .element(screen.getByText("Old", { exact: true }))
        .not.toBeInTheDocument();
    });

    test("a fixed transaction leaves the view", async () => {
      seed();
      const screen = await renderApp({ url: "/?issues=1" });
      await expect.element(screen.getByText("Broken")).toBeVisible();

      ledger.issues = ledger.issues.filter((i) => i.message !== "Bad.");
      await screen.getByText("Broken", { exact: true }).click();
      await screen.getByLabelText("Edit payee").fill("Fixed");
      await userEvent.keyboard("{Enter}");

      await expect.element(screen.getByText("Fixed")).not.toBeInTheDocument();
      await expect
        .element(screen.getByText("Old", { exact: true }))
        .toBeVisible();
    });

    test("says so when there are no issues", async () => {
      addTransaction("2026-03-03", "Fine", [
        ["Assets:Bank", "-1"],
        ["Expenses:Food", "1"],
      ]);
      const screen = await renderApp({ url: "/?issues=1" });

      await expect
        .element(screen.getByText("No issues match these filters."))
        .toBeVisible();
    });
  });
});
