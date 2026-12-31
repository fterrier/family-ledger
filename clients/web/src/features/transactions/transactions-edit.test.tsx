import { http } from "msw";
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { apiError } from "../../testing/mocks/handlers";
import { addAccount, addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp, worker } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const rowOf = (screen: Screen, name: RegExp) =>
  screen.getByRole("grid", { name: "Transactions" }).getByRole("row", { name });

const postingsOf = (i = 0) =>
  ledger.transactions[i]?.postings.map((p) => [p.account_name, p.units.amount]);

function unassignedCoop() {
  addAccount("Expenses:Food");
  return addTransaction("2026-03-01", "Coop", [
    ["Assets:Bank", "-20"],
    [null, "20"],
  ]);
}

async function assign(screen: Screen, account: string) {
  await rowOf(screen, /Unassigned/)
    .getByText("Unassigned")
    .click();
  await screen.getByLabelText("Edit account").fill(account);
  await userEvent.keyboard("{Enter}");
}

describe("Editing", () => {
  test("assigning an account to an unassigned posting saves it", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await assign(screen, "Expenses:Food");

    await expect
      .element(rowOf(screen, /Expenses:Food/))
      .toMatchTextContent(/20\.00 CHF/);
    await expect
      .poll(() => postingsOf())
      .toEqual([
        ["Assets:Bank", "-20"],
        ["Expenses:Food", "20"],
      ]);
    expect(ledger.transactions[0]?.etag).toBe('"2"');
  });

  test("the edit shows before the server confirms it", async () => {
    unassignedCoop();
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    // Holds the save, then falls through to the default handler.
    worker.use(
      http.patch("/api/transactions/:id", async () => {
        await released;
      }),
    );
    const screen = await renderApp();

    await assign(screen, "Expenses:Food");

    await expect.element(rowOf(screen, /Expenses:Food/)).toBeVisible();
    expect(ledger.transactions[0]?.postings[1]?.account_name).toBeNull();
    release();
    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Food");
  });

  test("a failed save is rolled back and reported", async () => {
    unassignedCoop();
    worker.use(
      http.patch("/api/transactions/:id", () =>
        apiError(500, "INTERNAL", "BOOM", "Database is down"),
      ),
    );
    const screen = await renderApp();

    await assign(screen, "Expenses:Food");

    await expect
      .element(screen.getByRole("alert"))
      .toMatchTextContent(
        /^Could not save Coop · \d{4}-\d{2}-\d{2}: Database is down$/,
      );
    await expect.element(rowOf(screen, /Unassigned/)).toBeVisible();
  });

  test("quick successive edits each save against the latest version", async () => {
    unassignedCoop();
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      http.patch(
        "/api/transactions/:id",
        async () => {
          await released;
        },
        { once: true },
      ),
    );
    const screen = await renderApp();

    await assign(screen, "Expenses:Food");
    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Enter}");
    release();

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop City");
    expect(ledger.transactions[0]?.etag).toBe('"3"');
    expect(postingsOf()).toEqual([
      ["Assets:Bank", "-20"],
      ["Expenses:Food", "20"],
    ]);
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  });

  test("an edit made elsewhere in the meantime is not overwritten", async () => {
    unassignedCoop();
    const screen = await renderApp();
    await expect.element(rowOf(screen, /Unassigned/)).toBeVisible();
    // Another client renames the payee after this page loaded.
    Object.assign(ledger.transactions[0] ?? {}, {
      payee: "Coop Pronto",
      etag: '"5"',
    });

    await assign(screen, "Expenses:Food");

    await expect
      .element(screen.getByRole("alert"))
      .toMatchTextContent(
        /Could not save Coop · \d{4}-\d{2}-\d{2}: Transaction was modified/,
      );
    expect(ledger.transactions[0]?.postings[1]?.account_name).toBeNull();
    // The page reloads the current version.
    await expect
      .element(screen.getByText("Coop Pronto", { exact: true }))
      .toBeVisible();
  });

  test("an account clicked before the accounts are in opens once they are", async () => {
    unassignedCoop();
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      http.get("/api/accounts", async () => {
        await released;
      }),
    );
    const screen = await renderApp();

    await rowOf(screen, /Unassigned/)
      .getByText("Unassigned")
      .click();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByLabelText("Edit account").query()).toBeNull();
    release();

    await expect.element(screen.getByLabelText("Edit account")).toHaveFocus();
    await screen.getByLabelText("Edit account").fill("Expenses:Food");
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => postingsOf())
      .toEqual([
        ["Assets:Bank", "-20"],
        ["Expenses:Food", "20"],
      ]);
  });

  test("an unknown account is refused without saving", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await assign(screen, "Expenses:Nope");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent('No account "Expenses:Nope".');
    expect(ledger.transactions[0]?.etag).toBe('"1"');
  });

  test("editing the payee saves only the payee", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop City");
    expect(ledger.transactions[0]?.postings[1]?.account).toBeNull();
  });

  test("editing an empty narration", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await rowOf(screen, /Coop/)
      .getByRole("button", { name: "Add narration" })
      .click();
    await screen.getByLabelText("Edit narration").fill("Snacks");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => ledger.transactions[0]?.narration).toBe("Snacks");
  });

  test("a long payee leaves room to add a narration", async () => {
    addTransaction(
      "2026-03-01",
      "TWINT *Coop Pronto Zürich Hauptbahnhof Shopville 8001 Zürich CH Karte 1234",
      [
        ["Assets:Bank", "-2"],
        ["Expenses:Food", "2"],
      ],
    );
    const screen = await renderApp();

    const row = rowOf(screen, /TWINT/).first();
    await row.hover();
    const add = row.getByRole("button", { name: "Add narration" }).element();
    const cell = add.closest('[role="gridcell"]');
    expect(cell).not.toBeNull();
    expect(add.getBoundingClientRect().right).toBeLessThanOrEqual(
      cell?.getBoundingClientRect().right ?? 0,
    );
  });

  test("Tab saves like Enter", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Tab}");

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop City");
    await expect
      .element(screen.getByLabelText("Edit payee"))
      .not.toBeInTheDocument();
  });

  test("Escape cancels an edit", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Something else");
    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByLabelText("Edit payee"))
      .not.toBeInTheDocument();
    expect(ledger.transactions[0]?.payee).toBe("Coop");
  });
});

describe("Saving safely", () => {
  test("clicking away cancels an edit; only Enter or Tab saves", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await screen.getByText("Coop", { exact: true }).click();
    await expect
      .element(screen.getByText("Enter to save · Esc to cancel"))
      .toBeVisible();
    await screen.getByLabelText("Edit payee").fill("Oops");
    await screen.getByRole("heading", { name: "Ledger" }).click();

    await expect
      .element(screen.getByLabelText("Edit payee"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText("Coop", { exact: true }))
      .toBeVisible();
    expect(ledger.transactions[0]?.payee).toBe("Coop");
    expect(ledger.transactions[0]?.etag).toBe('"1"');
  });

  test("the last save can be undone", async () => {
    unassignedCoop();
    const screen = await renderApp();
    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop City");

    await expect
      .element(screen.getByRole("status").filter({ hasText: /^Saved/ }))
      .toMatchTextContent(/^Saved Coop City · \d{4}-\d{2}-\d{2}\.Undo$/);
    await screen.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop");
    await expect
      .element(screen.getByText("Coop", { exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Undo" }))
      .not.toBeInTheDocument();
  });

  test("undo does not overwrite a change made elsewhere since", async () => {
    unassignedCoop();
    const screen = await renderApp();
    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop City");
    // Another client edits it after this save.
    Object.assign(ledger.transactions[0] ?? {}, {
      payee: "Coop Pronto",
      etag: '"9"',
    });

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toMatchTextContent(/Transaction was modified/);
    expect(ledger.transactions[0]?.payee).toBe("Coop Pronto");
  });
});
