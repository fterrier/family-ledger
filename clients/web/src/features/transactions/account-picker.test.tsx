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
  test("words match anywhere in order; Enter saves the best match", async () => {
    unassignedCoop();
    const screen = await renderApp();
    const input = await editAccount(screen);

    await input.fill("food groc");

    await expect
      .element(screen.getByRole("option", { selected: true }))
      .toHaveTextContent("Expenses:Food:Groceries");
    await userEvent.keyboard("{Enter}");
    await expect.poll(accountOf).toBe("Expenses:Food:Groceries");
  });

  test("the leaf-named account ranks first; arrows choose another", async () => {
    unassignedCoop();
    const screen = await renderApp();
    const input = await editAccount(screen);

    await input.fill("food");

    expect(options(screen)).toEqual([
      "Expenses:Food",
      "Expenses:Food:Groceries",
      "Expenses:Seafood",
    ]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Tab}");
    await expect.poll(accountOf).toBe("Expenses:Seafood");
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

  test("the add-posting form picks an account, then goes to the amount", async () => {
    unassignedCoop();
    const screen = await renderApp();
    await screen
      .getByRole("grid", { name: "Transactions" })
      .getByRole("button", { name: "Add posting" })
      .click();

    await screen
      .getByRole("combobox", { name: "New posting account" })
      .fill("groc");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(screen.getByRole("combobox", { name: "New posting account" }))
      .toHaveValue("Expenses:Food:Groceries");
    await expect
      .element(screen.getByLabelText("New posting amount"))
      .toHaveFocus();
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
    await userEvent.keyboard("{Enter}");

    await expect
      .element(screen.getByRole("combobox", { name: "Account" }))
      .toHaveValue("Expenses:Food:Groceries");
    await expect.element(screen.getByText("Coop")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Migros")).toBeVisible();
  });
});
