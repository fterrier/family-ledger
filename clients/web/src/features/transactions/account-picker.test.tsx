import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addAccount, addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const accountOf = () => ledger.transactions[0]?.postings[1]?.account_name;

function unassignedCoop() {
  addAccount("Expenses:Food");
  addAccount("Expenses:Food:Groceries");
  addAccount("Expenses:Seafood");
  addAccount("Expenses:Old", { end: "2025-12-31" });
  return addTransaction("2026-03-01", "Coop", [
    ["Assets:Liquid:ZKB:Checking", "-20"],
    [null, "20"],
  ]);
}

async function editAccount(screen: Screen) {
  await screen
    .getByRole("grid", { name: "Transactions" })
    .getByText("Unassigned")
    .click();
  return screen.getByRole("combobox", { name: "Edit account" });
}

const options = (screen: Screen) =>
  screen
    .getByRole("listbox")
    .getByRole("option")
    .elements()
    .map((o) => o.textContent);

describe("Account picker", () => {
  test("typing only suggests: Enter saves exactly the text in the box", async () => {
    unassignedCoop();
    const screen = await renderApp();
    const input = await editAccount(screen);

    await input.fill("food groc");

    expect(options(screen)[0]).toBe("Expenses:Food:Groceries");
    expect(screen.getByRole("option", { selected: true }).query()).toBeNull();
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent('No account "food groc".');
    expect(ledger.transactions[0]?.etag).toBe('"1"');
  });

  test("arrows put a suggestion in the box; Enter saves it", async () => {
    unassignedCoop();
    const screen = await renderApp();
    const input = await editAccount(screen);

    await input.fill("food");

    expect(options(screen)).toEqual([
      "Expenses:Food",
      "Expenses:Food:Groceries",
      "Expenses:Seafood",
    ]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    await expect.element(input).toHaveValue("Expenses:Seafood");
    // The list still shows what was typed.
    expect(options(screen)).toHaveLength(3);
    await expect
      .element(screen.getByRole("option", { selected: true }))
      .toHaveTextContent("Expenses:Seafood");
    await userEvent.keyboard("{Enter}");
    await expect.poll(accountOf).toBe("Expenses:Seafood");
  });

  test("the accounts are listed alphabetically, typing only filters them", async () => {
    unassignedCoop();
    // Used last, which does not move it up the list.
    addTransaction("2026-03-02", "Fish", [
      ["Assets:Liquid:ZKB:Checking", "-5"],
      ["Expenses:Seafood", "5"],
    ]);
    const screen = await renderApp();
    await (await editAccount(screen)).click();

    expect(options(screen)).toEqual([
      "Assets:Liquid:ZKB:Checking",
      "Expenses:Food",
      "Expenses:Food:Groceries",
      "Expenses:Seafood",
    ]);
    await userEvent.keyboard("g");
    expect(options(screen)).toEqual([
      "Assets:Liquid:ZKB:Checking",
      "Expenses:Food:Groceries",
    ]);
  });

  test("exfo suggests Expenses:Food first", async () => {
    unassignedCoop();
    const screen = await renderApp();
    const input = await editAccount(screen);

    await input.fill("exfo");
    await userEvent.keyboard("{ArrowDown}{Tab}");

    await expect.poll(accountOf).toBe("Expenses:Food");
  });

  test("clicking an option saves it", async () => {
    unassignedCoop();
    const screen = await renderApp();
    const input = await editAccount(screen);
    await input.fill("sea");

    await screen.getByRole("option", { name: "Expenses:Seafood" }).click();

    await expect.poll(accountOf).toBe("Expenses:Seafood");
  });

  test("an account closed on the transaction's date is shown but cannot be picked", async () => {
    unassignedCoop();
    const screen = await renderApp();
    const input = await editAccount(screen);

    await input.fill("old");

    await expect
      .element(screen.getByRole("option", { name: /Expenses:Old/ }))
      .toHaveAttribute("aria-disabled", "true");
    await expect
      .element(screen.getByRole("option", { name: /Expenses:Old/ }))
      .toMatchTextContent(/closed/);
    expect(screen.getByRole("option", { selected: true }).query()).toBeNull();
  });

  test("the account filter picks from the accounts too", async () => {
    unassignedCoop();
    addTransaction("2026-03-02", "Migros", [
      ["Assets:Liquid:ZKB:Checking", "-5"],
      ["Expenses:Food:Groceries", "5"],
    ]);
    const screen = await renderApp();
    await expect.element(screen.getByText("Migros")).toBeVisible();

    await screen.getByRole("combobox", { name: "Account" }).fill("groc");
    await userEvent.keyboard("{ArrowDown}{Enter}");

    await expect
      .element(screen.getByRole("combobox", { name: "Account" }))
      .toHaveValue("Expenses:Food:Groceries");
    await expect.element(screen.getByText("Coop")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Migros")).toBeVisible();
  });
});
