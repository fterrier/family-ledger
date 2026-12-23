import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import {
  addAttachment,
  addBalanceAssertion,
  addTransaction,
  ledger,
} from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
const attachmentRow = (screen: Screen, file: string) =>
  grid(screen).getByRole("row", { name: new RegExp(file) });
const activeText = () =>
  document.querySelector('[aria-current="true"]')?.textContent ?? null;

function coopWithStatement() {
  addTransaction("2026-03-02", "Coop", [
    ["Assets:Bank", "-20"],
    ["Expenses:Food", "20"],
  ]);
  return addAttachment("2026-03-01", "Assets:Bank", "march.pdf");
}

describe("Attachments in the journal", () => {
  test("show the file, its account and a link to the document", async () => {
    coopWithStatement();
    const screen = await renderApp();

    const row = attachmentRow(screen, "march.pdf");
    await expect
      .element(row)
      .toMatchTextContent(/2026-03-01.*Attachment.*Assets:Bank.*march\.pdf/);
    await expect
      .element(row.getByRole("link", { name: "Open march.pdf" }))
      .toHaveAttribute("href", "https://paperless.example/documents/1/");
  });

  test("show their status until the document is stored", async () => {
    addAttachment("2026-03-01", "Assets:Bank", "new.pdf", {
      status: "pending_upload",
      document_url: null,
    });
    addAttachment("2026-03-02", "Assets:Bank", "broken.pdf", {
      status: "failed",
      document_url: null,
    });
    const screen = await renderApp();

    await expect
      .element(attachmentRow(screen, "new.pdf"))
      .toMatchTextContent(/Not uploaded/);
    await expect
      .element(attachmentRow(screen, "broken.pdf"))
      .toMatchTextContent(/Storage failed/);
    expect(
      attachmentRow(screen, "new.pdf").getByRole("link").query(),
    ).toBeNull();
  });

  test("can be shown alone, or hidden", async () => {
    coopWithStatement();
    addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    const screen = await renderApp({ url: "/?show=attachments" });

    await expect.element(attachmentRow(screen, "march.pdf")).toBeVisible();
    expect(grid(screen).getByText("Coop").query()).toBeNull();
    expect(grid(screen).getByText("100.00").query()).toBeNull();

    const show = screen.getByRole("group", { name: "Show" });
    await show.getByRole("button", { name: "Transactions" }).click();
    await show.getByRole("button", { name: "Attachments" }).click();

    await expect.element(grid(screen).getByText("Coop")).toBeVisible();
    await expect
      .element(grid(screen).getByText("march.pdf"))
      .not.toBeInTheDocument();
  });

  test("follow the account and date filters", async () => {
    coopWithStatement();
    addAttachment("2026-03-01", "Assets:Card", "card.pdf");
    addAttachment("2025-12-31", "Assets:Bank", "december.pdf");
    const screen = await renderApp({
      url: "/?account_name=Assets:Bank&from_date=2026-01-01",
    });

    await expect.element(attachmentRow(screen, "march.pdf")).toBeVisible();
    expect(grid(screen).getByText("card.pdf").query()).toBeNull();
    expect(grid(screen).getByText("december.pdf").query()).toBeNull();
  });

  test("have no unassigned postings or currency: those filters hide them, like balances", async () => {
    coopWithStatement();
    addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    addTransaction("2026-03-03", "Migros", [
      ["Assets:Bank", "-5"],
      [null, "5"],
    ]);
    const screen = await renderApp({ url: "/?unassigned=1" });

    await expect.element(grid(screen).getByText("Migros")).toBeVisible();
    expect(grid(screen).getByText("march.pdf").query()).toBeNull();
    expect(grid(screen).getByText("100.00").query()).toBeNull();
  });

  test("appear in the issues view when flagged, and i stops at them", async () => {
    coopWithStatement();
    const pending = addAttachment("2026-02-01", "Assets:Bank", "pending.pdf", {
      status: "pending_upload",
      document_url: null,
    });
    ledger.issues = [
      {
        target: pending.name,
        code: "attachment_pending_upload",
        severity: "warning",
        message: "No file uploaded yet.",
      },
    ];
    const screen = await renderApp();
    await expect.element(attachmentRow(screen, "pending.pdf")).toBeVisible();
    grid(screen).element().focus();

    await userEvent.keyboard("i");
    expect(activeText()).toBe("Assets:Bank");

    await screen.getByRole("button", { name: /issue/ }).click();
    await expect.element(attachmentRow(screen, "pending.pdf")).toBeVisible();
    expect(grid(screen).getByText("march.pdf").query()).toBeNull();
  });
});
