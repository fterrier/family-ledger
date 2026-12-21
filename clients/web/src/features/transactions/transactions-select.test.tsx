import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addTransaction } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

/** Four transactions, shown newest first: Denner, Coop, Migros, Aldi. */
function fourShops() {
  addTransaction("2026-03-01", "Aldi", [
    ["Assets:Bank", "-1"],
    ["Expenses:Food", "1"],
  ]);
  addTransaction("2026-03-02", "Migros", [
    ["Assets:Bank", "-2"],
    ["Expenses:Food", "2"],
  ]);
  addTransaction("2026-03-03", "Coop", [
    ["Assets:Bank", "-3"],
    ["Expenses:Food", "3"],
  ]);
  addTransaction("2026-03-04", "Denner", [
    ["Assets:Bank", "-4"],
    ["Expenses:Food", "4"],
  ]);
}

const checkbox = (screen: Screen, payee: string) =>
  screen.getByRole("checkbox", { name: `Select ${payee}` });
const bar = (screen: Screen) =>
  screen.getByRole("toolbar", { name: "Selection" });

async function focusGrid(screen: Screen) {
  const grid = screen.getByRole("grid", { name: "Transactions" });
  await expect.element(grid).toBeVisible();
  grid.element().focus();
}

describe("Selection", () => {
  test("a transaction's checkbox selects it; Clear empties the selection", async () => {
    fourShops();
    const screen = await renderApp();

    await checkbox(screen, "Coop").click();

    await expect.element(checkbox(screen, "Coop")).toBeChecked();
    await expect.element(bar(screen)).toMatchTextContent(/1 selected/);
    await bar(screen).getByRole("button", { name: "Clear" }).click();
    await expect.element(checkbox(screen, "Coop")).not.toBeChecked();
    await expect.element(bar(screen)).not.toBeInTheDocument();
  });

  test("selecting does not move the rows", async () => {
    fourShops();
    const screen = await renderApp();
    const coop = checkbox(screen, "Coop");
    await expect.element(coop).toBeInTheDocument();
    const top = () => coop.element().getBoundingClientRect().top;
    const before = top();

    await coop.click();
    await expect.element(bar(screen)).toBeVisible();

    // Still under the pointer, so a second click can undo the first.
    expect(top()).toBe(before);
  });

  test("Shift-click selects the range from the last checked", async () => {
    fourShops();
    const screen = await renderApp();

    await checkbox(screen, "Denner").click();
    await checkbox(screen, "Migros").click({ modifiers: ["Shift"] });

    for (const payee of ["Denner", "Coop", "Migros"]) {
      await expect.element(checkbox(screen, payee)).toBeChecked();
    }
    await expect.element(checkbox(screen, "Aldi")).not.toBeChecked();
    await expect.element(bar(screen)).toMatchTextContent(/3 selected/);
  });

  test("Space toggles, Shift+↓ extends, Ctrl+A selects all, Esc clears", async () => {
    fourShops();
    const screen = await renderApp();
    await expect.element(screen.getByText("Denner")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("{ArrowDown} ");
    await expect.element(checkbox(screen, "Denner")).toBeChecked();
    await userEvent.keyboard(
      "{Shift>}{ArrowDown}{ArrowDown}{ArrowDown}{/Shift}",
    );
    // Three lines down is Coop's header: both transactions are selected.
    await expect.element(checkbox(screen, "Coop")).toBeChecked();
    await expect.element(bar(screen)).toMatchTextContent(/2 selected/);

    await userEvent.keyboard("{Control>}a{/Control}");
    await expect.element(bar(screen)).toMatchTextContent(/4 selected/);
    await userEvent.keyboard("{Escape}");
    await expect.element(bar(screen)).not.toBeInTheDocument();
  });

  test("the header checkbox selects all, and shows a partial selection", async () => {
    fourShops();
    const screen = await renderApp();
    const all = screen.getByRole("checkbox", { name: "Select all" });

    await checkbox(screen, "Coop").click();
    await expect.element(all).toBePartiallyChecked();
    await all.click();
    await expect.element(bar(screen)).toMatchTextContent(/4 selected/);
    await expect.element(all).toBeChecked();
    await all.click();
    await expect.element(bar(screen)).not.toBeInTheDocument();
  });

  test("changing a filter clears the selection", async () => {
    fourShops();
    const screen = await renderApp();

    await checkbox(screen, "Coop").click();
    await screen.getByRole("combobox", { name: "Account" }).fill("Unassigned");

    await expect
      .element(screen.getByText("No transactions match these filters."))
      .toBeVisible();
    await expect.element(bar(screen)).not.toBeInTheDocument();
  });
});
