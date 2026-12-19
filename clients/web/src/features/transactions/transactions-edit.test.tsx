import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addAccount, addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp, worker } from "../../testing/test-utils";

const rowOf = (screen: Awaited<ReturnType<typeof renderApp>>, payee: RegExp) =>
  screen.getByRole("table", { name: "Transactions" }).getByRole("row", {
    name: payee,
  });

function uncategorizedCoop() {
  addAccount("Expenses:Food");
  return addTransaction("2026-03-01", "Coop", [
    ["Assets:Bank", "-20"],
    [null, "20"],
  ]);
}

async function categorize(
  screen: Awaited<ReturnType<typeof renderApp>>,
  account: string,
) {
  await rowOf(screen, /Coop/).getByText("Uncategorized").click();
  await screen.getByLabelText("Edit account").fill(account);
  await userEvent.keyboard("{Enter}");
}

describe("Inline editing", () => {
  test("categorizing an uncategorized row saves the account", async () => {
    const transaction = uncategorizedCoop();
    const screen = await renderApp();

    await categorize(screen, "Expenses:Food");

    await expect
      .element(rowOf(screen, /Coop/))
      .toMatchTextContent(/Assets:Bank.*Expenses:Food.*20\.00 CHF/);
    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Food");
    expect(ledger.transactions[0]?.update_time).toBe(
      transaction.update_time + 1,
    );
  });

  test("the edit shows before the server confirms it", async () => {
    uncategorizedCoop();
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    // Holds the save, then falls through to the default handler.
    worker.use(
      http.patch("/api/transactions/:id", async () => {
        await released;
      }),
    );
    const screen = await renderApp();

    await categorize(screen, "Expenses:Food");

    await expect
      .element(rowOf(screen, /Coop/))
      .toMatchTextContent(/Expenses:Food/);
    expect(ledger.transactions[0]?.postings[1]?.account_name).toBeNull();
    release();
    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Food");
  });

  test("a failed save is rolled back and reported", async () => {
    uncategorizedCoop();
    worker.use(
      http.patch("/api/transactions/:id", () =>
        HttpResponse.json(
          { detail: { code: "boom", message: "Database is down" } },
          { status: 500 },
        ),
      ),
    );
    const screen = await renderApp();

    await categorize(screen, "Expenses:Food");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Could not save Coop: Database is down");
    await expect
      .element(rowOf(screen, /Coop/))
      .toMatchTextContent(/Uncategorized/);
  });

  test("an unknown account is refused without saving", async () => {
    uncategorizedCoop();
    const screen = await renderApp();

    await categorize(screen, "Expenses:Nope");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Unknown account: Expenses:Nope");
    expect(ledger.transactions[0]?.update_time).toBe(1);
  });

  test("an account closed on the transaction date is refused", async () => {
    addAccount("Expenses:Old", { end: "2025-12-31" });
    uncategorizedCoop();
    const screen = await renderApp();

    await categorize(screen, "Expenses:Old");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Expenses:Old is not open on 2026-03-01");
  });

  test("editing the payee saves only the payee", async () => {
    uncategorizedCoop();
    const screen = await renderApp();

    await rowOf(screen, /Coop/).getByText("Coop").click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop City");
    await expect.element(rowOf(screen, /Coop City/)).toBeVisible();
    expect(ledger.transactions[0]?.postings[1]?.account).toBeNull();
  });

  test("Escape cancels an edit", async () => {
    uncategorizedCoop();
    const screen = await renderApp();

    await rowOf(screen, /Coop/).getByText("Coop").click();
    await screen.getByLabelText("Edit payee").fill("Something else");
    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByLabelText("Edit payee"))
      .not.toBeInTheDocument();
    await expect.element(rowOf(screen, /Coop/)).toBeVisible();
    expect(ledger.transactions[0]?.payee).toBe("Coop");
  });

  test("lowering an amount leaves the remainder uncategorized", async () => {
    addTransaction("2026-03-01", "Migros", [
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "100"],
    ]);
    const screen = await renderApp();

    await rowOf(screen, /Migros/)
      .getByText("100.00 CHF")
      .click();
    await screen.getByLabelText("Edit amount").fill("60");
    await userEvent.keyboard("{Enter}");

    const table = screen.getByRole("table", { name: "Transactions" });
    await expect
      .element(table.getByRole("row", { name: /Expenses:Food/ }))
      .toMatchTextContent(/60\.00 CHF/);
    await expect
      .element(table.getByRole("row", { name: /Uncategorized/ }))
      .toMatchTextContent(/40\.00 CHF/);
  });

  test("cost/price rows only allow payee and narration edits", async () => {
    addTransaction(
      "2026-03-01",
      "Broker",
      [
        ["Assets:Bank", "-1000"],
        ["Assets:Broker:VTI", "5", "VTI"],
      ],
      {},
    );
    const vti = ledger.transactions[0]?.postings[1];
    if (vti) {
      vti.cost = { amount: "200", symbol: "CHF" };
      vti.weight = { amount: "1000", symbol: "CHF" };
    }
    const screen = await renderApp();

    await rowOf(screen, /Broker/)
      .getByText("Assets:Broker:VTI")
      .click();
    await rowOf(screen, /Broker/)
      .getByText("1,000.00 CHF")
      .click();

    expect(screen.getByLabelText("Edit account").query()).toBeNull();
    expect(screen.getByLabelText("Edit amount").query()).toBeNull();
    await rowOf(screen, /Broker/)
      .getByText("Broker")
      .click();
    await expect.element(screen.getByLabelText("Edit payee")).toBeVisible();
  });
});
