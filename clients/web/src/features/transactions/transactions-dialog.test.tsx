import { http } from "msw";
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { apiError } from "../../testing/mocks/handlers";
import { addAccount, addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp, worker } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
const dialog = (screen: Screen) =>
  screen.getByRole("dialog", { name: "Edit transaction" });
const postingsOf = () =>
  ledger.transactions[0]?.postings.map((p) => [p.account_name, p.units.amount]);

function migros() {
  addAccount("Expenses:Household");
  return addTransaction("2026-03-01", "Migros", [
    ["Assets:Bank", "-100"],
    ["Expenses:Food", "100"],
  ]);
}

async function open(screen: Screen, payee = "Migros") {
  await grid(screen)
    .getByRole("row", { name: new RegExp(payee) })
    .first()
    .getByRole("button", { name: "Edit" })
    .click();
  await expect.element(dialog(screen)).toBeVisible();
}

describe("Edit dialog for a transaction", () => {
  test("shows the transaction's fields and postings", async () => {
    migros();
    const screen = await renderApp();

    await open(screen);

    await expect
      .element(dialog(screen).getByLabelText("Date"))
      .toHaveValue("2026-03-01");
    await expect
      .element(dialog(screen).getByLabelText("Payee"))
      .toHaveValue("Migros");
    await expect
      .element(dialog(screen).getByLabelText("Posting 1 account"))
      .toHaveValue("Assets:Bank");
    await expect
      .element(dialog(screen).getByLabelText("Posting 2 amount"))
      .toHaveValue("100.00"); // formatted while not being edited
    await expect
      .element(dialog(screen).getByRole("button", { name: "Save" }))
      .toBeDisabled();
    // Suggestions wait for typing: none just because the payee has focus.
    await expect.element(dialog(screen).getByLabelText("Payee")).toHaveFocus();
    await expect
      .element(dialog(screen).getByRole("listbox"))
      .not.toBeInTheDocument();
  });

  test("previews the server's remainder as amounts change, saving nothing", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);

    await dialog(screen).getByLabelText("Posting 2 amount").fill("60");

    await expect
      .element(dialog(screen).getByRole("status", { name: "Remainder" }))
      .toMatchTextContent(/Unassigned.*40\.00 CHF/);
    expect(postingsOf()).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "100"],
    ]);
    expect(ledger.transactions[0]?.etag).toBe('"1"');
  });

  test("saves the date, payee and postings", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);

    await dialog(screen).getByLabelText("Date").fill("2026-03-05");
    await dialog(screen).getByLabelText("Payee").fill("Migros City");
    await dialog(screen).getByLabelText("Posting 2 amount").fill("60");
    await dialog(screen)
      .getByLabelText("Posting 3 account")
      .fill("Expenses:Household");
    await dialog(screen).getByLabelText("Posting 3 amount").fill("40");
    await dialog(screen).getByLabelText("Posting 3 currency").fill("CHF");
    await dialog(screen).getByRole("button", { name: "Save" }).click();

    await expect.element(dialog(screen)).not.toBeInTheDocument();
    expect(ledger.transactions[0]).toMatchObject({
      transaction_date: "2026-03-05",
      payee: "Migros City",
    });
    expect(postingsOf()).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "60"],
      ["Expenses:Household", "40"],
    ]);
    await expect.element(grid(screen).getByText("Migros City")).toBeVisible();
  });

  test("a new line is always ready after the last one", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);

    await expect
      .element(dialog(screen).getByLabelText("Posting 3 account"))
      .toHaveValue("");
    await dialog(screen)
      .getByLabelText("Posting 3 account")
      .fill("Expenses:Household");

    await expect
      .element(dialog(screen).getByLabelText("Posting 4 account"))
      .toHaveValue("");
  });

  test("the unassigned rest can be assigned to a new line", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);
    await dialog(screen).getByLabelText("Posting 2 amount").fill("60");

    await dialog(screen).getByRole("button", { name: "Assign" }).click();

    await expect
      .element(dialog(screen).getByLabelText("Posting 3 amount"))
      .toHaveValue("40.00");
    await expect
      .element(dialog(screen).getByLabelText("Posting 3 account"))
      .toHaveFocus();
  });

  test("an amount being edited shows its exact text", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);

    await dialog(screen).getByLabelText("Posting 1 amount").click();

    await expect
      .element(dialog(screen).getByLabelText("Posting 1 amount"))
      .toHaveValue("-100");
  });

  test("Enter in an amount goes to the next line, it never saves", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);

    await dialog(screen).getByLabelText("Posting 1 amount").fill("-90");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(dialog(screen).getByLabelText("Posting 2 account"))
      .toHaveFocus();
    await expect.element(dialog(screen)).toBeVisible();
    expect(ledger.transactions[0]?.etag).toBe('"1"');
  });

  test("removes a posting; Ctrl+Enter saves", async () => {
    addTransaction("2026-03-01", "Migros", [
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "60"],
      ["Expenses:Household", "40"],
    ]);
    const screen = await renderApp();
    await open(screen);

    await dialog(screen)
      .getByRole("button", { name: "Remove posting 3" })
      .click();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");

    await expect.element(dialog(screen)).not.toBeInTheDocument();
    expect(postingsOf()).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "60"],
      [null, "40"],
    ]);
  });

  test("keeps the cost and price of a posting", async () => {
    const t = addTransaction("2026-03-01", "Broker", [
      ["Assets:Bank", "-1000"],
      ["Assets:Broker:VTI", "5", "VTI"],
    ]);
    const vti = t.postings[1];
    if (vti) vti.cost = { amount: "200", symbol: "CHF" };
    const screen = await renderApp();
    await open(screen, "Broker");

    await expect
      .element(dialog(screen).getByLabelText("Posting 2 cost"))
      .toHaveValue("200 CHF");
    await dialog(screen).getByLabelText("Posting 2 amount").fill("6");
    await dialog(screen).getByRole("button", { name: "Save" }).click();

    await expect
      .poll(() => ledger.transactions[0]?.postings[1])
      .toMatchObject({
        units: { amount: "6", symbol: "VTI" },
        cost: { amount: "200", symbol: "CHF" },
      });
  });

  test("shows a refused save in the dialog and stays open", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);
    const stored = ledger.transactions[0];
    if (stored) stored.etag = '"99"';

    await dialog(screen).getByLabelText("Payee").fill("Migros City");
    await dialog(screen).getByRole("button", { name: "Save" }).click();

    await expect
      .element(dialog(screen).getByRole("alert"))
      .toMatchTextContent(/modified since/);
    expect(ledger.transactions[0]?.payee).toBe("Migros");
  });

  test("shows what the preview refuses", async () => {
    migros();
    worker.use(
      http.patch("/api/transactions/:id", () =>
        apiError(
          400,
          "INVALID_ARGUMENT",
          "account_closed",
          "Expenses:Food is closed on 2026-03-01.",
        ),
      ),
    );
    const screen = await renderApp();
    await open(screen);

    await dialog(screen).getByLabelText("Posting 2 amount").fill("60");

    await expect
      .element(dialog(screen).getByRole("alert"))
      .toMatchTextContent("Expenses:Food is closed on 2026-03-01.");
  });

  test("Escape asks before discarding changes", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);
    await dialog(screen).getByLabelText("Payee").fill("Migros City");

    await userEvent.keyboard("{Escape}");
    await dialog(screen).getByRole("button", { name: "Keep editing" }).click();
    await expect
      .element(dialog(screen).getByLabelText("Payee"))
      .toHaveValue("Migros City");

    await userEvent.keyboard("{Escape}");
    await dialog(screen).getByRole("button", { name: "Discard" }).click();
    await expect.element(dialog(screen)).not.toBeInTheDocument();
    expect(ledger.transactions[0]?.payee).toBe("Migros");
  });

  test("deletes the transaction once confirmed", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);

    await dialog(screen).getByRole("button", { name: "Delete" }).click();
    await dialog(screen)
      .getByRole("button", { name: "Delete transaction" })
      .click();

    await expect.poll(() => ledger.transactions).toHaveLength(0);
    await expect.element(dialog(screen)).not.toBeInTheDocument();
  });

  test("e opens the transaction under the cursor", async () => {
    migros();
    const screen = await renderApp();
    await expect.element(grid(screen).getByText("Migros")).toBeVisible();
    grid(screen).element().focus();

    await userEvent.keyboard("{ArrowDown}{ArrowDown}e");

    await expect.element(dialog(screen)).toBeVisible();
  });

  test("a save can be undone", async () => {
    migros();
    const screen = await renderApp();
    await open(screen);
    await dialog(screen).getByLabelText("Posting 2 amount").fill("60");
    await dialog(screen).getByRole("button", { name: "Save" }).click();
    await expect.poll(postingsOf).toHaveLength(3);

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect.poll(postingsOf).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "100"],
    ]);
  });
});
