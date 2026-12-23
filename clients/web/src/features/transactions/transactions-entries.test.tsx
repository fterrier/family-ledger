import { http } from "msw";
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { setDefaultCurrency } from "../../lib/preferences";
import { apiError } from "../../testing/mocks/handlers";
import {
  addAccount,
  addAttachment,
  addBalanceAssertion,
  addTransaction,
  ledger,
} from "../../testing/mocks/ledger";
import { renderApp, worker } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const dialog = (screen: Screen, name: string) =>
  screen.getByRole("dialog", { name });
const kind = (screen: Screen, name: string, label: string) =>
  dialog(screen, name)
    .getByRole("group", { name: "Kind of entry" })
    .getByRole("button", { name: label });

async function openNew(screen: Screen, label: "Balance" | "Attachment") {
  await screen.getByRole("button", { name: "New", exact: true }).click();
  await kind(screen, "New transaction", label).click();
  return dialog(screen, `New ${label.toLowerCase()}`);
}

const pdf = () =>
  new File(["%PDF-1.4 statement"], "statement.pdf", {
    type: "application/pdf",
  });

describe("New entries", () => {
  test("New opens a transaction; the kind can be switched", async () => {
    addAccount("Assets:Bank");
    const screen = await renderApp();

    await screen.getByRole("button", { name: "New", exact: true }).click();

    await expect
      .element(kind(screen, "New transaction", "Transaction"))
      .toHaveAttribute("aria-pressed", "true");
    await kind(screen, "New transaction", "Balance").click();
    await expect.element(dialog(screen, "New balance")).toBeVisible();
    await expect
      .element(dialog(screen, "New balance").getByLabelText("Account"))
      .toHaveFocus();
  });

  test("switching kind after typing asks before discarding", async () => {
    const screen = await renderApp();
    await screen.getByRole("button", { name: "New", exact: true }).click();
    await dialog(screen, "New transaction").getByLabelText("Payee").fill("Bak");

    await kind(screen, "New transaction", "Balance").click();
    await dialog(screen, "New transaction")
      .getByRole("button", { name: "Keep editing" })
      .click();
    await expect
      .element(dialog(screen, "New transaction").getByLabelText("Payee"))
      .toHaveValue("Bak");

    await kind(screen, "New transaction", "Balance").click();
    await dialog(screen, "New transaction")
      .getByRole("button", { name: "Discard" })
      .click();
    await expect.element(dialog(screen, "New balance")).toBeVisible();
  });

  test("editing an entry shows no kind switch", async () => {
    addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    const screen = await renderApp();

    await screen
      .getByRole("button", { name: "Edit balance of Assets:Bank" })
      .click();

    await expect.element(dialog(screen, "Edit balance")).toBeVisible();
    await expect
      .element(
        dialog(screen, "Edit balance").getByRole("group", {
          name: "Kind of entry",
        }),
      )
      .not.toBeInTheDocument();
  });
});

describe("Default currency", () => {
  test("new entries are in the default currency of the settings", async () => {
    addTransaction("2026-03-01", "Migros", [["Assets:Bank", "-10"]]);
    setDefaultCurrency("EUR");
    const screen = await renderApp();

    await screen.getByRole("button", { name: "New", exact: true }).click();
    await expect
      .element(
        dialog(screen, "New transaction").getByLabelText("Posting 1 currency"),
      )
      .toHaveValue("EUR");
    await kind(screen, "New transaction", "Balance").click();
    await expect
      .element(dialog(screen, "New balance").getByLabelText("Currency"))
      .toHaveValue("EUR");
  });

  test("an edited transaction's new line is in the default currency, not the last line's", async () => {
    addTransaction("2026-03-01", "Broker", [
      ["Assets:Bank", "-1000"],
      ["Assets:Broker:VTI", "5", "VTI"],
    ]);
    setDefaultCurrency("CHF");
    const screen = await renderApp();

    await screen.getByRole("button", { name: "Edit", exact: true }).click();

    await expect
      .element(
        dialog(screen, "Edit transaction").getByLabelText("Posting 3 currency"),
      )
      .toHaveValue("CHF");
  });
});

describe("No default currency", () => {
  test("a new balance's currency starts empty, whatever the ledger holds", async () => {
    addTransaction("2026-03-01", "Broker", [["Assets:Broker:VTI", "5", "VTI"]]);
    const screen = await renderApp();

    await screen.getByRole("button", { name: "New", exact: true }).click();
    await kind(screen, "New transaction", "Balance").click();

    const currency = dialog(screen, "New balance").getByLabelText("Currency");
    await expect.element(currency).toHaveValue("");
    await expect.element(currency).toHaveAttribute("placeholder", "Currency");
  });
});

describe("Balances", () => {
  test("creates a balance on the account, in the default currency", async () => {
    addAccount("Assets:Bank");
    setDefaultCurrency("CHF");
    const screen = await renderApp();
    const balance = await openNew(screen, "Balance");

    // An empty amount reads like a posting's: "Amount", then the currency.
    await expect
      .element(balance.getByLabelText("Amount"))
      .toHaveAttribute("placeholder", "Amount");
    await balance.getByLabelText("Account").fill("Assets:Bank");
    await balance.getByLabelText("Date").fill("2026-03-01");
    await balance.getByLabelText("Amount").fill("1234.50");
    await expect.element(balance.getByLabelText("Currency")).toHaveValue("CHF");
    await balance.getByRole("button", { name: "Create" }).click();

    await expect.element(balance).not.toBeInTheDocument();
    expect(ledger.balanceAssertions).toMatchObject([
      {
        account: ledger.accounts[0]?.name,
        assertion_date: "2026-03-01",
        amount: { amount: "1234.50", symbol: "CHF" },
      },
    ]);
    await expect.element(screen.getByText("1,234.50")).toBeVisible();
  });

  test("an unknown account is refused before saving", async () => {
    const screen = await renderApp();
    const balance = await openNew(screen, "Balance");

    await balance.getByLabelText("Account").fill("Assets:Nowhere");
    await balance.getByLabelText("Amount").fill("10");
    await balance.getByRole("button", { name: "Create" }).click();

    await expect
      .element(balance.getByRole("alert"))
      .toHaveTextContent('No account "Assets:Nowhere".');
    expect(ledger.balanceAssertions).toHaveLength(0);
  });

  test("edits a balance, showing what the ledger has there", async () => {
    const assertion = addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    ledger.issues = [
      {
        target: assertion.name,
        code: "balance_assertion_failed",
        severity: "error",
        message: "Balance assertion not satisfied.",
        details: { symbol: "CHF", actual_amount: "90", diff: "-10" },
      },
    ];
    const screen = await renderApp();

    await screen
      .getByRole("button", { name: "Edit balance of Assets:Bank" })
      .click();
    const balance = dialog(screen, "Edit balance");

    await expect
      .element(balance.getByText("Actual 90.00 CHF, off by -10.00"))
      .toBeVisible();
    await expect
      .element(balance.getByLabelText("Amount"))
      .toHaveValue("100.00");
    await balance.getByLabelText("Amount").fill("90");
    await balance.getByRole("button", { name: "Save" }).click();

    await expect.element(balance).not.toBeInTheDocument();
    expect(ledger.balanceAssertions[0]?.amount).toEqual({
      amount: "90",
      symbol: "CHF",
    });
  });

  test("the e key edits the balance under the cursor", async () => {
    addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    const screen = await renderApp();

    const grid = screen.getByRole("grid", { name: "Transactions" });
    await expect.element(screen.getByText("Assets:Bank")).toBeVisible();
    grid.element().focus();
    await userEvent.keyboard("{ArrowDown}e");

    await expect.element(dialog(screen, "Edit balance")).toBeVisible();
  });

  test("deletes a balance after confirming", async () => {
    addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    const screen = await renderApp();

    await screen
      .getByRole("button", { name: "Edit balance of Assets:Bank" })
      .click();
    const balance = dialog(screen, "Edit balance");
    await balance.getByRole("button", { name: "Delete" }).click();
    await balance.getByRole("button", { name: "Delete balance" }).click();

    await expect.element(balance).not.toBeInTheDocument();
    expect(ledger.balanceAssertions).toHaveLength(0);
  });
});

describe("Attachments", () => {
  test("creates an attachment and uploads its file", async () => {
    addAccount("Assets:Bank");
    addTransaction("2026-03-01", "Migros", [["Assets:Bank", "-10"]]);
    const screen = await renderApp();
    const attachment = await openNew(screen, "Attachment");

    await attachment.getByLabelText("Account").fill("Assets:Bank");
    await attachment.getByLabelText("File").upload(pdf());
    await expect.element(attachment.getByText("statement.pdf")).toBeVisible();
    await attachment.getByRole("button", { name: "Create" }).click();

    await expect.element(attachment).not.toBeInTheDocument();
    expect(ledger.attachments).toMatchObject([
      {
        account: ledger.accounts[0]?.name,
        original_filename: "statement.pdf",
        media_type: "application/pdf",
        status: "pending_storage",
      },
    ]);
    expect(ledger.uploads).toEqual([
      { name: ledger.attachments[0]?.name, file: "statement.pdf" },
    ]);
  });

  test("an attachment needs a file", async () => {
    addAccount("Assets:Bank");
    const screen = await renderApp();
    const attachment = await openNew(screen, "Attachment");

    await attachment.getByLabelText("Account").fill("Assets:Bank");
    await attachment.getByRole("button", { name: "Create" }).click();

    await expect
      .element(attachment.getByRole("alert"))
      .toHaveTextContent("Choose a file to attach.");
    expect(ledger.attachments).toHaveLength(0);
  });

  test("a failed upload is retried without creating it twice", async () => {
    addAccount("Assets:Bank");
    const screen = await renderApp();
    worker.use(
      http.post(
        /\/api\/attachments\/[^/]+:upload$/,
        () => apiError(503, "UNAVAILABLE", "STORAGE_DOWN", "Storage is down"),
        { once: true },
      ),
    );
    const attachment = await openNew(screen, "Attachment");
    await attachment.getByLabelText("Account").fill("Assets:Bank");
    await attachment.getByLabelText("File").upload(pdf());

    await attachment.getByRole("button", { name: "Create" }).click();
    await expect
      .element(attachment.getByRole("alert"))
      .toHaveTextContent("Storage is down");
    await attachment.getByRole("button", { name: "Create" }).click();

    await expect.element(attachment).not.toBeInTheDocument();
    expect(ledger.attachments).toHaveLength(1);
    expect(ledger.uploads).toHaveLength(1);
  });

  test("replaces the file of an attachment", async () => {
    addAttachment("2026-03-01", "Assets:Bank", "old.pdf");
    const screen = await renderApp();

    await screen
      .getByRole("button", { name: "Edit attachment old.pdf" })
      .click();
    const attachment = dialog(screen, "Edit attachment");
    await expect
      .element(attachment.getByRole("link", { name: "Open old.pdf" }))
      .toBeVisible();
    await attachment.getByLabelText("File").upload(pdf());
    await attachment.getByRole("button", { name: "Save" }).click();

    await expect.element(attachment).not.toBeInTheDocument();
    expect(ledger.uploads).toEqual([
      { name: ledger.attachments[0]?.name, file: "statement.pdf" },
    ]);
    expect(ledger.attachments[0]?.status).toBe("pending_storage");
  });

  test("deletes an attachment after confirming", async () => {
    addAttachment("2026-03-01", "Assets:Bank", "old.pdf");
    const screen = await renderApp();

    await screen
      .getByRole("button", { name: "Edit attachment old.pdf" })
      .click();
    const attachment = dialog(screen, "Edit attachment");
    await attachment.getByRole("button", { name: "Delete" }).click();
    await attachment.getByRole("button", { name: "Delete attachment" }).click();

    await expect.element(attachment).not.toBeInTheDocument();
    expect(ledger.attachments).toHaveLength(0);
  });
});
