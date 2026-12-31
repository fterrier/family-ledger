import { http } from "msw";
import { apiError } from "../../testing/mocks/handlers";
import { describe, expect, test } from "vitest";
import { addAccount, ledger } from "../../testing/mocks/ledger";
import { renderApp, requests, worker } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;
const dialog = (screen: Screen, name: string) =>
  screen.getByRole("dialog", { name });
const row = (screen: Screen, name: string) =>
  screen.getByRole("row").filter({ hasText: name });

describe("Accounts", () => {
  test("the sidebar opens the accounts, as a tree under their parents", async () => {
    addAccount("Expenses:Food", { start: "2020-01-01" });
    addAccount("Expenses:Food:Groceries", {
      start: "2021-05-01",
      end: "2025-12-31",
    });
    const screen = await renderApp();

    await screen
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Accounts" })
      .click();

    await expect
      .element(screen.getByRole("heading", { name: "Accounts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("treegrid", { name: "Accounts" }))
      .toBeVisible();
    // "Expenses" is only a parent: no account, no dates.
    await expect
      .element(row(screen, "Expenses"))
      .toMatchTextContent(/^Expenses$/);
    await expect
      .element(row(screen, "Expenses"))
      .toHaveAttribute("aria-level", "1");
    await expect
      .element(row(screen, "Food"))
      .toHaveAttribute("aria-level", "2");
    await expect
      .element(row(screen, "Groceries"))
      .toHaveAttribute("aria-level", "3");
    await expect
      .element(row(screen, "Groceries"))
      .toMatchTextContent(/2021-05-01.*2025-12-31/);
  });

  test("a row is edited like a ledger line: hovered, it shows Edit at its end", async () => {
    addAccount("Expenses:Food");
    const screen = await renderApp({ url: "/accounts" });
    const food = row(screen, "Food");
    const edit = food.getByRole("button", {
      name: "Edit account Expenses:Food",
    });

    await expect.element(edit).toHaveTextContent("Edit");
    // The name is plain text: Edit is the row's only button, in its last cell.
    expect(food.getByRole("button").elements()).toHaveLength(1);
    expect(food.getByRole("gridcell").last().element()).toContainElement(
      edit.element(),
    );
    expect(getComputedStyle(edit.element()).opacity).toBe("0");
    const resting = getComputedStyle(food.element()).backgroundColor;

    await food.hover();

    await expect.poll(() => getComputedStyle(edit.element()).opacity).toBe("1");
    expect(getComputedStyle(food.element()).backgroundColor).not.toBe(resting);
  });

  test("an account's dates are changed in its dialog", async () => {
    addAccount("Expenses:Food", { start: "2020-01-01" });
    const screen = await renderApp({ url: "/accounts" });

    await screen
      .getByRole("button", { name: "Edit account Expenses:Food" })
      .click();
    const edit = dialog(screen, "Edit account");
    await expect
      .element(edit.getByLabelText("Account"))
      .toHaveValue("Expenses:Food");
    await expect
      .element(edit.getByLabelText("Opens on"))
      .toHaveValue("2020-01-01");
    await expect.element(edit.getByLabelText("Closes on")).toHaveValue("");
    // Accounts are never deleted, only closed.
    await expect
      .element(edit.getByRole("button", { name: "Delete" }))
      .not.toBeInTheDocument();
    await edit.getByLabelText("Closes on").fill("2026-12-31");
    const lists = requests("GET", /^\/(accounts|transactions)$/);
    await edit.getByRole("button", { name: "Save" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.accounts[0]).toMatchObject({
      account_name: "Expenses:Food",
      effective_start_date: "2020-01-01",
      effective_end_date: "2026-12-31",
    });
    await expect
      .element(row(screen, "Food"))
      .toMatchTextContent(/2020-01-01.*2026-12-31/);
    // Only the saved account changed: no list was loaded.
    expect(lists).toEqual([]);
  });

  test("a new account is created and shown under its parent", async () => {
    addAccount("Expenses:Food");
    const screen = await renderApp({ url: "/accounts" });

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = dialog(screen, "New account");
    await create.getByLabelText("Account").fill("Expenses:Travel");
    await create.getByLabelText("Opens on").fill("2026-01-01");
    const lists = requests("GET", /^\/accounts$/);
    await create.getByRole("button", { name: "Create" }).click();

    await expect.element(create).not.toBeInTheDocument();
    expect(ledger.accounts.at(-1)).toMatchObject({
      account_name: "Expenses:Travel",
      effective_start_date: "2026-01-01",
      effective_end_date: null,
    });
    await expect
      .element(row(screen, "Travel"))
      .toHaveAttribute("aria-level", "2");
    expect(lists).toEqual([]);
  });

  test("what the server refuses is shown, and the dialog stays open", async () => {
    addAccount("Expenses:Food");
    worker.use(
      http.post("/api/accounts", () =>
        apiError(
          400,
          "INVALID_ARGUMENT",
          "INVALID_ACCOUNT_NAME",
          "Account names start with a root type.",
        ),
      ),
    );
    const screen = await renderApp({ url: "/accounts" });

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = dialog(screen, "New account");
    await create.getByLabelText("Account").fill("Food");
    await create.getByLabelText("Opens on").fill("2026-01-01");
    await create.getByRole("button", { name: "Create" }).click();

    await expect
      .element(create.getByRole("alert"))
      .toHaveTextContent("Account names start with a root type.");
    expect(ledger.accounts).toHaveLength(1);
  });
});
