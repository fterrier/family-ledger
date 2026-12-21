import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addAccount, addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const checkbox = (screen: Screen, payee: string) =>
  screen.getByRole("checkbox", { name: `Select ${payee}` });
const bar = (screen: Screen) =>
  screen.getByRole("toolbar", { name: "Selection" });
const alert = (screen: Screen) => screen.getByRole("alert");
const accountsOf = (payee: string) =>
  ledger.transactions
    .find((t) => t.payee === payee)
    ?.postings.map((p) => p.account_name);

async function select(screen: Screen, ...payees: string[]) {
  for (const payee of payees) await checkbox(screen, payee).click();
}

async function assign(screen: Screen, account: string) {
  await bar(screen).getByRole("button", { name: "Assign account" }).click();
  await screen.getByLabelText("Account to assign").fill(account);
  await userEvent.keyboard("{Enter}");
}

describe("Assign account", () => {
  test("fills the one unassigned posting of each selected transaction", async () => {
    addAccount("Expenses:Food");
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);
    addTransaction("2026-03-02", "Migros", [
      ["Assets:Bank", "-30"],
      [null, "30"],
    ]);
    const screen = await renderApp();

    await select(screen, "Coop", "Migros");
    await assign(screen, "Expenses:Food");

    await expect
      .poll(() => accountsOf("Coop"))
      .toEqual(["Assets:Bank", "Expenses:Food"]);
    await expect
      .poll(() => accountsOf("Migros"))
      .toEqual(["Assets:Bank", "Expenses:Food"]);
    await expect.element(bar(screen)).not.toBeInTheDocument();
  });

  test("skips a transaction with several unassigned postings, and says so", async () => {
    addAccount("Expenses:Food");
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);
    addTransaction("2026-03-02", "Split", [
      ["Assets:Bank", "-30"],
      [null, "10"],
      [null, "20"],
    ]);
    const screen = await renderApp();

    await select(screen, "Coop", "Split");
    await assign(screen, "Expenses:Food");

    await expect
      .poll(() => accountsOf("Coop"))
      .toEqual(["Assets:Bank", "Expenses:Food"]);
    await expect
      .element(alert(screen))
      .toMatchTextContent(/Skipped Split: more than one unassigned posting/);
    expect(accountsOf("Split")).toEqual(["Assets:Bank", null, null]);
    // What was skipped stays selected, to finish by hand.
    await expect.element(checkbox(screen, "Split")).toBeChecked();
    await expect.element(checkbox(screen, "Coop")).not.toBeChecked();
  });

  test("reports a transaction changed elsewhere instead of overwriting it", async () => {
    addAccount("Expenses:Food");
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    const stored = ledger.transactions[0];
    if (stored) stored.etag = '"99"';

    await select(screen, "Coop");
    await assign(screen, "Expenses:Food");

    await expect.element(alert(screen)).toMatchTextContent(/Coop/);
    expect(accountsOf("Coop")).toEqual(["Assets:Bank", null]);
  });
});

describe("Merge", () => {
  function pair() {
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);
    addTransaction("2026-03-03", "COOP-4711 BASEL", [
      ["Expenses:Food", "20"],
      [null, "-20"],
    ]);
  }

  test("is offered for exactly two transactions", async () => {
    pair();
    addTransaction("2026-03-05", "Aldi", [
      ["Assets:Bank", "-1"],
      [null, "1"],
    ]);
    const screen = await renderApp();
    const merge = bar(screen).getByRole("button", { name: "Merge" });

    await select(screen, "Coop");
    await expect.element(merge).not.toBeInTheDocument();
    await select(screen, "Aldi");
    await expect.element(merge).toBeVisible();
    await select(screen, "COOP-4711 BASEL");
    await expect.element(merge).not.toBeInTheDocument();
  });

  test("merges the two into the one chosen to keep", async () => {
    pair();
    const screen = await renderApp();

    await select(screen, "Coop", "COOP-4711 BASEL");
    await bar(screen).getByRole("button", { name: "Merge" }).click();
    await screen.getByRole("button", { name: /Keep Coop/ }).click();

    await expect.poll(() => ledger.transactions.length).toBe(1);
    expect(ledger.transactions[0]).toMatchObject({
      payee: "Coop",
      transaction_date: "2026-03-01",
    });
    expect(accountsOf("Coop")).toEqual(["Assets:Bank", "Expenses:Food"]);
    await expect
      .element(screen.getByText("COOP-4711 BASEL"))
      .not.toBeInTheDocument();
    await expect.element(bar(screen)).not.toBeInTheDocument();
  });

  test("Cancel merges nothing", async () => {
    pair();
    const screen = await renderApp();

    await select(screen, "Coop", "COOP-4711 BASEL");
    await bar(screen).getByRole("button", { name: "Merge" }).click();
    await screen
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel" })
      .click();

    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    expect(ledger.transactions).toHaveLength(2);
  });

  test("reports a merge the server refuses, and changes nothing", async () => {
    pair();
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    const stored = ledger.transactions[1];
    if (stored) stored.etag = '"99"';

    await select(screen, "Coop", "COOP-4711 BASEL");
    await bar(screen).getByRole("button", { name: "Merge" }).click();
    await screen.getByRole("button", { name: /Keep Coop/ }).click();

    await expect.element(alert(screen)).toMatchTextContent(/Could not merge/);
    expect(ledger.transactions).toHaveLength(2);
  });
});
