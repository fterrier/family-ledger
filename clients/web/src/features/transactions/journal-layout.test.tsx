import { describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import {
  addAttachment,
  addBalanceAssertion,
  addTransaction,
  ledger,
} from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const ISSUE = "Posting 2 has no account, so the transaction cannot balance.";
const NARRATION =
  "Weekly groceries for the family, bought on the way home from work";
const box = (element: Element) => element.getBoundingClientRect();
const cut = (element: Element) => element.scrollWidth > element.clientWidth;
const cellOf = (element: Element) => {
  const cell = element.closest('[role="gridcell"]');
  if (!cell) throw new Error("Not in a cell.");
  return cell;
};
const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });

/** A flagged transaction with a long narration. */
function flagged(payee = "Coop") {
  const t = addTransaction(
    "2026-03-02",
    payee,
    [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ],
    { narration: NARRATION },
  );
  ledger.issues.push({
    target: t.name,
    code: "x",
    severity: "error",
    message: ISSUE,
  });
}

async function topLine(screen: Screen, payee: string) {
  const row = grid(screen)
    .getByRole("row", { name: new RegExp(payee) })
    .first();
  await expect.element(row.getByTitle(ISSUE)).toBeInTheDocument();
  const issue = row.getByTitle(ISSUE).element();
  return {
    summary: cellOf(issue),
    issue,
    message: row.getByText(ISSUE).element(),
    payee: row.getByText(payee, { exact: true }).element(),
    narration: row.getByText(NARRATION).element(),
    actions: cellOf(row.getByRole("button", { name: "Edit" }).element()),
  };
}

describe("A journal entry's top line", () => {
  test("spans the row up to its actions, its issue at the right end", async () => {
    await page.viewport(1600, 600);
    flagged();
    const screen = await renderApp();

    const line = await topLine(screen, "Coop");

    // Over the amount and details columns, up to the actions.
    expect(Math.abs(box(line.summary).right - box(line.actions).left)).toBe(0);
    // The issue at its right end, the narration in full.
    expect(box(line.summary).right - box(line.issue).right).toBeLessThan(12);
    expect(cut(line.narration)).toBe(false);
    expect(cut(line.message)).toBe(false);
  });

  test("the narration gives way first, then the issue to its sign", async () => {
    await page.viewport(1400, 600);
    flagged("Migros");
    const long = `Coop ${"Pronto Zürich Hauptbahnhof ".repeat(6)}`.trim();
    flagged(long);
    const screen = await renderApp();

    const line = await topLine(screen, "Migros");
    // The narration is cut; the payee and the whole issue still show.
    expect(cut(line.narration)).toBe(true);
    expect(cut(line.payee)).toBe(false);
    expect(cut(line.message)).toBe(false);

    // A payee longer than the row: only the sign is left, the message is
    // its tooltip.
    const crowded = await topLine(screen, long);
    // No narration left: only its padding, within its negative margins.
    expect(box(crowded.narration).width).toBeLessThanOrEqual(8);
    expect(box(crowded.issue).width).toBeGreaterThan(8);
    expect(box(crowded.issue).width).toBeLessThan(40);
    expect(crowded.issue.getAttribute("title")).toBe(ISSUE);
  });

  test("a long payee uses the room the row has", async () => {
    await page.viewport(1300, 600);
    const payee =
      "TWINT *Coop Pronto Zürich Hauptbahnhof Shopville 8001 Zürich CH";
    addTransaction("2026-03-02", payee, [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    const screen = await renderApp();

    const shown = grid(screen).getByText(payee, { exact: true });
    await expect.element(shown).toBeVisible();
    expect(cut(shown.element())).toBe(false);
  });

  test("Add payee and Add narration look like Edit", async () => {
    await page.viewport(1300, 600);
    addTransaction("2026-03-02", null, [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    const screen = await renderApp();
    const row = grid(screen)
      .getByRole("row", { name: /2026-03-02/ })
      .first();
    await expect.element(row).toBeVisible();
    await row.hover();

    const look = (name: string) => {
      const s = getComputedStyle(
        row.getByRole("button", { name, exact: true }).element(),
      );
      return [s.fontSize, s.fontWeight, s.color, s.height, s.paddingLeft];
    };
    expect(look("Add payee")).toEqual(look("Edit"));
    expect(look("Add narration")).toEqual(look("Edit"));
  });

  test("Add payee's text starts where a payee's does", async () => {
    addTransaction("2026-03-03", "Coop", [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    addTransaction("2026-03-02", null, [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    const screen = await renderApp();
    const payee = grid(screen).getByText("Coop", { exact: true });
    await expect.element(payee).toBeVisible();

    const add = grid(screen).getByRole("button", { name: "Add payee" });
    const padding = parseFloat(getComputedStyle(add.element()).paddingLeft);
    const payeeText =
      box(payee.element()).left +
      parseFloat(getComputedStyle(payee.element()).paddingLeft);
    expect(box(add.element()).left + padding).toBe(payeeText);
  });

  test("Add payee edits the payee", async () => {
    addTransaction("2026-03-02", null, [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    const screen = await renderApp();

    await grid(screen).getByRole("button", { name: "Add payee" }).click();

    await expect.element(screen.getByLabelText("Edit payee")).toHaveValue("");
  });
});

describe("A balance's or an attachment's line", () => {
  test("shows its issue at the right end of its summary", async () => {
    await page.viewport(1400, 600);
    const balance = addBalanceAssertion("2026-03-03", "Assets:Bank", "100");
    const attachment = addAttachment(
      "2026-03-02",
      "Assets:Bank",
      "statement.pdf",
    );
    ledger.issues = [
      { target: balance.name, code: "x", severity: "error", message: ISSUE },
      { target: attachment.name, code: "y", severity: "error", message: ISSUE },
    ];
    const screen = await renderApp();

    for (const name of [/Balance/, /statement\.pdf/]) {
      const row = grid(screen).getByRole("row", { name }).first();
      await expect.element(row.getByTitle(ISSUE)).toBeInTheDocument();
      const issue = row.getByTitle(ISSUE).element();
      expect(box(cellOf(issue)).right - box(issue).right).toBeLessThan(12);
    }
  });
});
