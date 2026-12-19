import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addAccount, addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
/** Text of the cell under the keyboard cursor. */
const activeText = () =>
  document.querySelector('[aria-current="true"]')?.textContent ?? null;

async function focusGrid(screen: Screen) {
  await expect.element(grid(screen)).toBeVisible();
  grid(screen).element().focus();
}

function coop() {
  addAccount("Expenses:Food");
  return addTransaction("2026-03-01", "Coop", [
    ["Assets:Bank", "-20"],
    [null, "20"],
  ]);
}

describe("Keyboard", () => {
  test("arrow keys move the cursor and Enter edits the cell", async () => {
    coop();
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("{ArrowDown}");
    expect(activeText()).toBe("Coop");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(activeText()).toBe("Unassigned");
    await userEvent.keyboard("{ArrowRight}");
    expect(activeText()).toBe("20.00 CHF");
    await userEvent.keyboard("{ArrowLeft}{Enter}");
    await screen.getByLabelText("Edit account").fill("Expenses:Food");
    await userEvent.keyboard("{Enter}");

    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Food");
    // Back in the grid, on the same (last) line.
    expect(document.activeElement).toBe(grid(screen).element());
    expect(activeText()).toBe("Expenses:Food");
  });

  test("typing on a cell starts editing it with that text", async () => {
    coop();
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("u");
    await userEvent.keyboard("E");
    await expect
      .element(screen.getByLabelText("Edit account"))
      .toHaveValue("E");
    await userEvent.keyboard("xpenses:Food{Enter}");

    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Food");
  });

  test("Tab saves and moves to the next cell", async () => {
    coop();
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("{ArrowDown}{Enter}");
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Tab}");

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop City");
    expect(activeText()).toBe("Add narration");
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByLabelText("Edit narration")).toBeVisible();
  });

  test("Escape cancels an edit and keeps the cursor", async () => {
    coop();
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}{Enter}");
    await screen.getByLabelText("Edit amount").fill("5");
    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByLabelText("Edit amount"))
      .not.toBeInTheDocument();
    expect(activeText()).toBe("-20.00 CHF");
    expect(ledger.transactions[0]?.etag).toBe('"1"');
  });

  test("u and i jump to the next unassigned posting and issue, out of view too", async () => {
    for (let i = 0; i < 80; i++) {
      addTransaction(
        `2026-02-${String((i % 28) + 1).padStart(2, "0")}`,
        `Shop ${String(i)}`,
        [
          ["Assets:Bank", "-1"],
          ["Expenses:Food", "1"],
        ],
      );
    }
    addTransaction("2025-01-01", "Old unassigned", [
      ["Assets:Bank", "-5"],
      [null, "5"],
    ]);
    const broken = addTransaction("2025-01-02", "Old broken", [
      ["Assets:Bank", "-5"],
      ["Expenses:Food", "5"],
    ]);
    ledger.issues = [
      { target: broken.name, code: "x", severity: "error", message: "Bad." },
    ];
    const screen = await renderApp();
    await expect.element(screen.getByText("82 transactions")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("u");
    await expect.element(grid(screen).getByText("Unassigned")).toBeVisible();
    expect(activeText()).toBe("Unassigned");

    await userEvent.keyboard("{ArrowUp}".repeat(3));
    await userEvent.keyboard("i");
    await expect.element(screen.getByText("Old broken")).toBeVisible();
    expect(activeText()).toBe("Old broken");
  });

  test("+ adds a posting to the transaction under the cursor", async () => {
    coop();
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("{ArrowDown}{ArrowDown}+");

    await expect
      .element(screen.getByLabelText("New posting account"))
      .toHaveFocus();
  });

  test("the shortcuts are listed from a button on the page", async () => {
    coop();
    const screen = await renderApp();

    await screen.getByRole("button", { name: "Keyboard shortcuts" }).click();

    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect.element(dialog).toBeVisible();
    await expect
      .element(dialog)
      .toMatchTextContent(/u\s*Jump to the next unassigned posting/);
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test("? in the journal shows the shortcuts", async () => {
    coop();
    const screen = await renderApp();
    await expect.element(screen.getByText("Coop")).toBeVisible();
    await focusGrid(screen);

    await userEvent.keyboard("?");

    await expect
      .element(screen.getByRole("dialog", { name: "Keyboard shortcuts" }))
      .toBeVisible();
  });
});
