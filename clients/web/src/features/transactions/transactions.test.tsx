import { describe, expect, test } from "vitest";
import { importedAt } from "../../testing/mocks/ledger";
import { addTransaction } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

const table = (screen: Awaited<ReturnType<typeof renderApp>>) =>
  screen.getByRole("grid", { name: "Transactions" });

describe("Transactions grid", () => {
  test("the last column is Details: cost and price, a balance's check, an attachment's link", async () => {
    addTransaction("2026-01-05", "Migros", [
      ["Assets:Bank", "-84.25"],
      ["Expenses:Food", "84.25"],
    ]);
    const screen = await renderApp();

    await expect
      .element(table(screen).getByRole("row").first())
      .toHaveTextContent("DateDescription / AccountAmountDetails");
  });

  test("lists transactions newest first as a journal of postings", async () => {
    addTransaction("2026-01-05", "Migros", [
      ["Assets:Bank", "-84.25"],
      ["Expenses:Food", "84.25"],
    ]);
    addTransaction(
      "2026-02-10",
      "Salary",
      [
        ["Income:Salary", "-5000"],
        ["Assets:Bank", "5000"],
      ],
      { narration: "February" },
    );

    const screen = await renderApp();

    const rows = table(screen).getByRole("row");
    await expect
      .element(rows.nth(1))
      .toMatchTextContent(/2026-02-10.*Salary.*February/);
    await expect
      .element(rows.nth(2))
      .toMatchTextContent(/Income:Salary.*-5,000\.00 CHF/);
    await expect
      .element(rows.nth(3))
      .toMatchTextContent(/Assets:Bank.*5,000\.00 CHF/);
    await expect.element(rows.nth(4)).toMatchTextContent(/2026-01-05.*Migros/);
    await expect
      .element(rows.nth(5))
      .toMatchTextContent(/Assets:Bank.*-84\.25 CHF/);
  });

  test("an unassigned posting is shown as unassigned", async () => {
    addTransaction("2026-01-05", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);

    const screen = await renderApp();

    await expect
      .element(table(screen).getByRole("row", { name: /Unassigned/ }))
      .toMatchTextContent(/20\.00 CHF/);
  });

  test("cost and price are shown as stored, not converted", async () => {
    const t = addTransaction("2026-01-05", "Broker", [
      ["Assets:Bank", "-1119.82"],
      ["Assets:Broker:VTI", "5", "VTI"],
      ["Assets:Cash:USD", "100", "USD"],
    ]);
    const [, vti, usd] = t.postings;
    if (vti && usd) {
      vti.cost = { amount: "200", symbol: "CHF" };
      usd.price = { amount: "1.1982", symbol: "CHF" };
    }

    const screen = await renderApp();

    await expect
      .element(table(screen).getByRole("row", { name: /VTI/ }))
      .toMatchTextContent(/5\.00 VTI.*\{200\.00 CHF\}/);
    await expect
      .element(table(screen).getByRole("row", { name: /Cash:USD/ }))
      .toMatchTextContent(/100\.00 USD.*@ 1\.1982 CHF/);
  });

  test("the journal is used with the mouse: no keyboard cursor or shortcuts", async () => {
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      ["Expenses:Food", "20"],
    ]);
    const screen = await renderApp();
    const grid = screen.getByRole("grid", { name: "Transactions" });
    await expect.element(grid.getByText("Coop")).toBeVisible();

    expect(grid.element().hasAttribute("tabindex")).toBe(false);
    await expect
      .element(screen.getByRole("button", { name: "Keyboard shortcuts" }))
      .not.toBeInTheDocument();
  });

  test("counts the transactions, in the singular for one", async () => {
    addTransaction("2026-01-05", "Migros", [
      ["Assets:Bank", "-84.25"],
      ["Expenses:Food", "84.25"],
    ]);
    const screen = await renderApp();

    await expect.element(screen.getByText("1 transaction")).toBeVisible();
  });

  test("says so when no transaction matches", async () => {
    const screen = await renderApp();

    await expect
      .element(screen.getByText("No transactions match these filters."))
      .toBeVisible();
  });

  test("every loaded line is drawn, so the browser finds it; more load while scrolling", async () => {
    for (let i = 0; i < 250; i++) {
      const day = String((i % 28) + 1).padStart(2, "0");
      const month = String(Math.floor(i / 28) + 1).padStart(2, "0");
      addTransaction(`2025-${month}-${day}`, `Payee ${String(i)}`, [
        ["Assets:Bank", "-1"],
        ["Expenses:Misc", "1"],
      ]);
    }
    const screen = await renderApp();
    const grid = table(screen);
    await expect.element(screen.getByText("100+ transactions")).toBeVisible();

    // The first page, every line of it: a header and two postings each,
    // under the column heads; the last of the page too.
    const lines = () => grid.element().querySelectorAll('[role="row"]').length;
    expect(lines()).toBe(1 + 100 * 3);
    await expect
      .element(grid.getByText("Payee 150", { exact: true }))
      .toBeInTheDocument();

    // Scrolling to the end loads the next page, each time, down to the
    // oldest.
    const scroller = grid.element();
    for (const shown of ["200+ transactions", "250 transactions"]) {
      scroller.scrollTop = scroller.scrollHeight;
      await expect.element(screen.getByText(shown)).toBeVisible();
    }
    await expect
      .element(grid.getByText("Payee 0", { exact: true }))
      .toBeInTheDocument();
    await expect.element(screen.getByText("250 transactions")).toBeVisible();
    expect(lines()).toBe(1 + 250 * 3);
  });

  test("filters come from the URL", async () => {
    addTransaction("2026-01-05", "January", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);
    addTransaction("2026-02-05", "February", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);

    const screen = await renderApp({
      url: "/?from_date=2026-02-01&to_date=2026-02-28",
    });

    await expect.element(screen.getByText("February")).toBeVisible();
    expect(screen.getByText("January").query()).toBeNull();
    await expect
      .element(screen.getByLabelText("From"))
      .toHaveValue("2026-02-01");
  });

  test("filtering by account shows that account's subtree only", async () => {
    addTransaction("2026-01-05", "Migros", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food:Groceries", "1"],
    ]);
    addTransaction("2026-01-06", "Garage", [
      ["Assets:Bank", "-1"],
      ["Expenses:Car", "1"],
    ]);
    const screen = await renderApp();
    await expect.element(screen.getByText("Garage")).toBeVisible();

    await screen.getByLabelText("Account").fill("Expenses:Food");

    await expect.element(screen.getByText("Garage")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Migros")).toBeVisible();
  });

  test("a year pill shows that calendar year", async () => {
    const year = new Date().getFullYear() - 1;
    addTransaction(`${String(year)}-06-01`, "Last year", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);
    addTransaction(`${String(year + 1)}-01-02`, "This year", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);
    const screen = await renderApp();

    await screen.getByRole("button", { name: String(year) }).click();

    await expect.element(screen.getByText("This year")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Last year")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: String(year) }))
      .toHaveAttribute("aria-pressed", "true");
    await expect
      .element(screen.getByLabelText("From"))
      .toHaveValue(`${String(year)}-01-01`);
  });

  test("Unassigned shows only transactions with unassigned postings", async () => {
    addTransaction("2026-03-02", "Migros", [
      ["Assets:Bank", "-10"],
      ["Expenses:Food", "10"],
    ]);
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);
    const screen = await renderApp();
    await expect.element(screen.getByText("Migros")).toBeVisible();

    const account = screen.getByRole("combobox", { name: "Account" });
    await account.click();
    // Listed first, before the accounts.
    await expect
      .element(screen.getByRole("option").first())
      .toHaveTextContent("Unassigned");
    await screen.getByRole("option", { name: "Unassigned" }).click();

    await expect.element(screen.getByText("Migros")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    await expect.element(account).toHaveValue("Unassigned");
  });

  test("an account replaces the Unassigned filter", async () => {
    addTransaction("2026-03-02", "Migros", [
      ["Assets:Bank", "-10"],
      ["Expenses:Food", "10"],
    ]);
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);
    const screen = await renderApp({ url: "/?unassigned=1" });
    const account = screen.getByRole("combobox", { name: "Account" });
    await expect.element(account).toHaveValue("Unassigned");
    await expect.element(screen.getByText("Migros")).not.toBeInTheDocument();

    await account.fill("Expenses:Food");

    await expect.element(screen.getByText("Migros")).toBeVisible();
    await expect.element(screen.getByText("Coop")).not.toBeInTheDocument();
  });

  test("Clear removes all filters", async () => {
    addTransaction("2026-01-05", "January", [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);
    const screen = await renderApp({ url: "/?from_date=2026-02-01" });
    await expect
      .element(screen.getByText("No transactions match these filters."))
      .toBeVisible();

    await screen.getByRole("button", { name: "Clear" }).click();

    await expect.element(screen.getByText("January")).toBeVisible();
    await expect.element(screen.getByLabelText("From")).toHaveValue("");
  });

  test("Last import shows only what the last import brought in", async () => {
    addTransaction(
      "2026-01-05",
      "Migros",
      [
        ["Assets:Bank", "-5"],
        [null, "5"],
      ],
      {
        import_metadata: importedAt("2026-02-01T10:00:00Z"),
      },
    );
    addTransaction(
      "2026-01-06",
      "Coop",
      [
        ["Assets:Bank", "-7"],
        [null, "7"],
      ],
      {
        import_metadata: importedAt("2026-03-01T10:00:00Z"),
      },
    );
    addTransaction("2026-01-07", "Bakery", [
      ["Assets:Bank", "-3"],
      [null, "3"],
    ]);
    const screen = await renderApp();
    await expect.element(table(screen).getByText("Bakery")).toBeVisible();

    const toggle = screen.getByRole("button", { name: "Last import" });
    await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();

    await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
    await expect
      .element(table(screen).getByText("Bakery"))
      .not.toBeInTheDocument();
    await expect.element(table(screen).getByText("Coop")).toBeVisible();
    expect(table(screen).getByText("Migros").query()).toBeNull();
  });
});
