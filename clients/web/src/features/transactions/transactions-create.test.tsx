import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addAccount, addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
const dialog = (screen: Screen) =>
  screen.getByRole("dialog", { name: "New transaction" });
const created = () => ledger.transactions.find((t) => t.payee === "Bakery");

function accounts() {
  addAccount("Assets:Bank");
  addAccount("Expenses:Food");
}

/** Fills the new transaction: 12.50 from the bank, the rest to food. */
async function fill(screen: Screen) {
  await dialog(screen).getByLabelText("Payee").fill("Bakery");
  await dialog(screen).getByLabelText("Posting 1 account").fill("Assets:Bank");
  await dialog(screen).getByLabelText("Posting 1 amount").fill("-12.50");
  await dialog(screen)
    .getByLabelText("Posting 2 account")
    .fill("Expenses:Food");
  await userEvent.keyboard("{Tab}");
}

describe("New transaction", () => {
  test("the New button opens an empty dialog dated today", async () => {
    accounts();
    const screen = await renderApp();

    await screen.getByRole("button", { name: "New", exact: true }).click();

    const today = new Date().toLocaleDateString("sv");
    await expect
      .element(dialog(screen).getByLabelText("Date"))
      .toHaveValue(today);
    await expect
      .element(dialog(screen).getByLabelText("Payee"))
      .toHaveValue("");
    await expect.element(dialog(screen).getByLabelText("Payee")).toHaveFocus();
    // An empty amount reads like a balance's: "Amount", then "Currency",
    // empty while no default currency is set.
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 amount"))
      .toHaveAttribute("placeholder", "Amount");
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 currency"))
      .toHaveValue("");
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 currency"))
      .toHaveAttribute("placeholder", "Currency");
    // One line to start; the next appears as soon as it is typed in.
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 account"))
      .toHaveValue("");
    await expect
      .element(dialog(screen).getByLabelText("Posting 2 account"))
      .not.toBeInTheDocument();
    await expect
      .element(dialog(screen).getByRole("button", { name: "Delete" }))
      .not.toBeInTheDocument();
  });

  test("previews the server's result: a posting without an amount takes the rest", async () => {
    accounts();
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();

    await fill(screen);

    await expect
      .element(dialog(screen).getByRole("status", { name: "Remainder" }))
      .toMatchTextContent(/Balanced/);
    // What the server fills in shows in the empty amount.
    await expect
      .element(dialog(screen).getByLabelText("Posting 2 amount"))
      .toHaveAttribute("placeholder", "12.50");
    expect(ledger.transactions).toHaveLength(0);
  });

  test("creates the transaction; it shows in the journal and can be undone", async () => {
    accounts();
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();
    await fill(screen);
    await dialog(screen).getByLabelText("Date").fill("2026-03-04");

    await dialog(screen).getByRole("button", { name: "Create" }).click();

    await expect.element(dialog(screen)).not.toBeInTheDocument();
    expect(created()).toMatchObject({ transaction_date: "2026-03-04" });
    expect(
      created()?.postings.map((p) => [p.account_name, p.units.amount]),
    ).toEqual([
      ["Assets:Bank", "-12.50"],
      ["Expenses:Food", "12.5"],
    ]);
    await expect.element(grid(screen).getByText("Bakery")).toBeVisible();

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect.poll(created).toBeUndefined();
  });

  test("empty posting lines are left out", async () => {
    accounts();
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();
    await fill(screen);

    await dialog(screen).getByRole("button", { name: "Create" }).click();

    await expect.poll(() => created()?.postings).toHaveLength(2);
  });

  test("suggests the payees used before, alphabetically", async () => {
    addTransaction("2025-11-20", "Zoo", [
      ["Assets:Bank", "-5"],
      [null, "5"],
    ]);
    addTransaction("2025-11-21", "Bio Shop", [
      ["Assets:Bank", "-5"],
      [null, "5"],
    ]);
    const screen = await renderApp();
    await expect.element(grid(screen).getByText("Zoo")).toBeVisible();
    await screen.getByRole("button", { name: "New", exact: true }).click();

    await dialog(screen).getByLabelText("Payee").fill("o");

    expect(
      dialog(screen)
        .getByRole("option")
        .elements()
        .map((o) => o.textContent),
    ).toEqual(["Bio Shop", "Zoo"]);
  });

  test("suggests payees used before, and offers their accounts", async () => {
    addTransaction("2025-11-20", "Migros", [
      ["Assets:Bank", "-5"],
      ["Expenses:Food", "5"],
    ]);
    const screen = await renderApp();
    await expect.element(grid(screen).getByText("Migros")).toBeVisible();
    await screen.getByRole("button", { name: "New", exact: true }).click();

    await dialog(screen).getByLabelText("Payee").fill("mig");
    await dialog(screen).getByRole("option", { name: "Migros" }).click();
    await dialog(screen)
      .getByRole("button", { name: "Use the accounts of Migros" })
      .click();

    await expect
      .element(dialog(screen).getByLabelText("Posting 1 account"))
      .toHaveValue("Assets:Bank");
    await expect
      .element(dialog(screen).getByLabelText("Posting 2 account"))
      .toHaveValue("Expenses:Food");
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 amount"))
      .toHaveValue("");
  });

  test("narration, cost and price are quiet fields, always there", async () => {
    accounts();
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();

    await dialog(screen).getByLabelText("Narration").fill("Bread");
    await fill(screen);
    // Like the amount: a placeholder says what goes there.
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 cost"))
      .toHaveAttribute("placeholder", "Cost");
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 price"))
      .toHaveAttribute("placeholder", "Price");
    await dialog(screen).getByLabelText("Posting 1 price").fill("1.10 EUR");
    await dialog(screen).getByRole("button", { name: "Create" }).click();

    await expect.poll(created).toMatchObject({ narration: "Bread" });
    expect(created()?.postings[0]?.price).toEqual({
      amount: "1.10",
      symbol: "EUR",
    });
  });

  test("the + between lines opens it dated like the line below", async () => {
    addTransaction("2025-11-20", "Migros", [
      ["Assets:Bank", "-5"],
      ["Expenses:Food", "5"],
    ]);
    addTransaction("2025-11-02", "Coop", [
      ["Assets:Bank", "-7"],
      ["Expenses:Food", "7"],
    ]);
    const screen = await renderApp();
    const coop = grid(screen).getByRole("row", { name: /Coop/ }).first();
    await expect.element(coop).toBeVisible();

    await coop.hover();
    await coop
      .getByRole("button", { name: "New transaction on 2025-11-02" })
      .click();

    await expect
      .element(dialog(screen).getByLabelText("Date"))
      .toHaveValue("2025-11-02");
  });
});
