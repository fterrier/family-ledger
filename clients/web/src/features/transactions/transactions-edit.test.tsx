import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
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

function migros() {
  addAccount("Expenses:Household");
  return addTransaction("2026-03-01", "Migros", [
    ["Assets:Bank", "-100"],
    ["Expenses:Food", "100"],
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
        HttpResponse.json(
          { detail: { code: "boom", message: "Database is down" } },
          { status: 500 },
        ),
      ),
    );
    const screen = await renderApp();

    await assign(screen, "Expenses:Food");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Could not save Coop: Database is down");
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
      .toMatchTextContent(/Could not save Coop: Transaction was modified/);
    expect(ledger.transactions[0]?.postings[1]?.account_name).toBeNull();
    // The page reloads the current version.
    await expect
      .element(screen.getByText("Coop Pronto", { exact: true }))
      .toBeVisible();
  });

  test("an unknown account is refused without saving", async () => {
    unassignedCoop();
    const screen = await renderApp();

    await assign(screen, "Expenses:Nope");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Unknown account: Expenses:Nope");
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

    await screen.getByRole("button", { name: "Add narration" }).click();
    await screen.getByLabelText("Edit narration").fill("Snacks");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => ledger.transactions[0]?.narration).toBe("Snacks");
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

  test("lowering an amount leaves the remainder unassigned", async () => {
    migros();
    const screen = await renderApp();

    await rowOf(screen, /Expenses:Food/)
      .getByText("100.00")
      .click();
    await screen.getByLabelText("Edit amount").fill("60");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(rowOf(screen, /Unassigned/))
      .toMatchTextContent(/40\.00 CHF/);
    expect(postingsOf()).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "60"],
      [null, "40"],
    ]);
  });

  test("the units of a posting with a cost are editable and keep the cost", async () => {
    const t = addTransaction("2026-03-01", "Broker", [
      ["Assets:Bank", "-1000"],
      ["Assets:Broker:VTI", "5", "VTI"],
    ]);
    const vti = t.postings[1];
    if (vti) vti.cost = { amount: "200", symbol: "CHF" };
    const screen = await renderApp();

    await rowOf(screen, /VTI/).getByText("5.00").click();
    await screen.getByLabelText("Edit amount").fill("6");
    await userEvent.keyboard("{Enter}");

    await expect
      .poll(() => ledger.transactions[0]?.postings[1])
      .toMatchObject({
        units: { amount: "6", symbol: "VTI" },
        cost: { amount: "200", symbol: "CHF" },
      });
  });

  test("adding a posting saves it; the server re-balances", async () => {
    migros();
    const screen = await renderApp();

    await rowOf(screen, /Migros/)
      .getByRole("button", { name: "Add posting" })
      .click();
    await screen
      .getByLabelText("New posting account")
      .fill("Expenses:Household");
    await screen.getByLabelText("New posting amount").fill("10");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(rowOf(screen, /Expenses:Household/))
      .toMatchTextContent(/10\.00 CHF/);
    await expect
      .element(rowOf(screen, /Unassigned/))
      .toMatchTextContent(/-10\.00 CHF/);
    expect(postingsOf()).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "100"],
      ["Expenses:Household", "10"],
      [null, "-10"],
    ]);
  });

  test("a new posting can be in another currency", async () => {
    migros();
    const screen = await renderApp();

    await rowOf(screen, /Migros/)
      .getByRole("button", { name: "Add posting" })
      .click();
    await screen
      .getByLabelText("New posting account")
      .fill("Expenses:Household");
    await screen.getByLabelText("New posting amount").fill("10 EUR");
    await userEvent.keyboard("{Enter}");

    await expect
      .poll(() => ledger.transactions[0]?.postings[2]?.units)
      .toEqual({ amount: "10", symbol: "EUR" });
  });

  test("removing a posting saves the rest; the server re-balances", async () => {
    addAccount("Expenses:Household");
    addTransaction("2026-03-01", "Migros", [
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "60"],
      ["Expenses:Household", "40"],
    ]);
    const screen = await renderApp();

    await rowOf(screen, /Expenses:Household/)
      .getByRole("button", { name: "Remove posting" })
      .click();

    await expect
      .element(rowOf(screen, /Unassigned/))
      .toMatchTextContent(/40\.00 CHF/);
    expect(postingsOf()).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "60"],
      [null, "40"],
    ]);
  });

  test("an unassigned posting cannot be removed", async () => {
    unassignedCoop();
    const screen = await renderApp();
    await expect.element(rowOf(screen, /Unassigned/)).toBeVisible();

    expect(
      rowOf(screen, /Unassigned/)
        .getByRole("button", { name: "Remove posting" })
        .query(),
    ).toBeNull();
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
    await screen.getByRole("heading", { name: "Transactions" }).click();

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
      .element(screen.getByRole("status"))
      .toHaveTextContent("Saved Coop City.Undo");
    await screen.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Coop");
    await expect
      .element(screen.getByText("Coop", { exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Undo" }))
      .not.toBeInTheDocument();
  });

  test("undo restores postings, e.g. after adding one", async () => {
    migros();
    const screen = await renderApp();
    await rowOf(screen, /Migros/)
      .getByRole("button", { name: "Add posting" })
      .click();
    await screen
      .getByLabelText("New posting account")
      .fill("Expenses:Household");
    await screen.getByLabelText("New posting amount").fill("10");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => postingsOf()).toHaveLength(4);

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect
      .poll(() => postingsOf())
      .toEqual([
        ["Assets:Bank", "-100"],
        ["Expenses:Food", "100"],
      ]);
  });

  test("Ctrl+Z in the journal undoes the last save", async () => {
    unassignedCoop();
    const screen = await renderApp();
    await assign(screen, "Expenses:Food");
    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Food");

    screen.getByRole("grid", { name: "Transactions" }).element().focus();
    await userEvent.keyboard("{Control>}z{/Control}");

    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBeNull();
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
