import { focusManager, onlineManager } from "@tanstack/react-query";
import { http } from "msw";
import { describe, expect, onTestFinished, test } from "vitest";
import { userEvent } from "vitest/browser";
import {
  addAccount,
  addBalanceAssertion,
  addTransaction,
  ledger,
} from "../../testing/mocks/ledger";
import { apiError } from "../../testing/mocks/handlers";
import { renderApp, requests, worker } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
const filters = (screen: Screen) =>
  screen.getByRole("search", { name: "Filters" });
const KEPT = "Edited since the list loaded";
/** Says how many entries were edited, in the title line. */
const note = (screen: Screen) =>
  screen.getByRole("status").filter({ hasText: /edited/ });

function seed() {
  addTransaction("2026-03-03", "Fine", [
    ["Assets:Bank", "-1"],
    ["Expenses:Food", "1"],
  ]);
  const broken = addTransaction("2026-03-02", "Broken", [
    ["Assets:Bank", "-2"],
    ["Expenses:Food", "2"],
  ]);
  ledger.issues = [
    { target: broken.name, code: "x", severity: "error", message: "Bad." },
  ];
}

async function fixBroken(screen: Screen) {
  await expect.element(screen.getByText("Broken")).toBeVisible();
  ledger.issues = [];
  await screen.getByText("Broken", { exact: true }).click();
  await screen.getByLabelText("Edit payee").fill("Fixed");
  await userEvent.keyboard("{Enter}");
}

describe("An edited entry", () => {
  test("stays, its date in italics, until Refresh reloads the list", async () => {
    seed();
    const screen = await renderApp({ url: "/?issues=1" });
    await expect.element(screen.getByText("Broken")).toBeVisible();

    await fixBroken(screen);

    await expect.element(note(screen)).toMatchTextContent(/^1 entry edited/);
    const date = grid(screen)
      .getByRole("row", { name: /Fixed/ })
      .getByText("2026-03-02");
    await expect.element(date).toHaveAttribute("title", KEPT);
    await expect.element(date).toHaveStyle("font-style: italic");

    await note(screen).getByRole("button", { name: "Refresh" }).click();

    await expect.element(screen.getByText("Fixed")).not.toBeInTheDocument();
    await expect.element(note(screen)).not.toBeInTheDocument();
  });

  test("a save from the edit dialog shows and is kept the same way", async () => {
    seed();
    const screen = await renderApp({ url: "/?issues=1" });
    await expect.element(screen.getByText("Broken")).toBeVisible();
    ledger.issues = [];

    await grid(screen)
      .getByRole("row", { name: /Broken/ })
      .getByRole("button", { name: "Edit" })
      .click();
    const edit = screen.getByRole("dialog");
    await edit.getByLabelText("Payee").fill("Fixed");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect.element(edit).not.toBeInTheDocument();

    await expect
      .element(
        grid(screen)
          .getByRole("row", { name: /Fixed/ })
          .getByText("2026-03-02"),
      )
      .toHaveAttribute("title", KEPT);
    await expect.element(note(screen)).toMatchTextContent(/^1 entry edited/);
  });

  test("an entry that still matches is marked too", async () => {
    seed();
    ledger.issues.push({
      target: ledger.transactions[0]?.name ?? "",
      code: "x",
      severity: "error",
      message: "Also bad.",
    });
    const screen = await renderApp({ url: "/?issues=1" });

    await screen.getByText("Broken", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Still broken");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => ledger.transactions[1]?.payee).toBe("Still broken");
    await expect
      .element(
        grid(screen)
          .getByRole("row", { name: /Still broken/ })
          .getByText("2026-03-02"),
      )
      .toHaveAttribute("title", KEPT);
    await expect.element(note(screen)).toMatchTextContent(/^1 entry edited/);
  });

  test("without filters too, it is marked until Refresh", async () => {
    seed();
    const screen = await renderApp();

    await screen.getByText("Fine", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Finer");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(
        grid(screen)
          .getByRole("row", { name: /Finer/ })
          .getByText("2026-03-03"),
      )
      .toHaveAttribute("title", KEPT);
    await expect.element(note(screen)).toMatchTextContent(/^1 entry edited/);

    await note(screen).getByRole("button", { name: "Refresh" }).click();

    await expect
      .element(
        grid(screen)
          .getByRole("row", { name: /Finer/ })
          .getByText("2026-03-03"),
      )
      .not.toHaveAttribute("title", KEPT);
    await expect.element(note(screen)).not.toBeInTheDocument();
  });

  test("the note is in the title line: the filters never move", async () => {
    seed();
    const screen = await renderApp({ url: "/?issues=1" });
    await expect.element(screen.getByText("Broken")).toBeVisible();
    const bar = filters(screen).element().getBoundingClientRect();

    await fixBroken(screen);

    await expect.element(note(screen)).toBeVisible();
    await expect.poll(() => ledger.transactions[1]?.payee).toBe("Fixed");
    expect(note(screen).element().closest("header")).not.toBeNull();
    expect(filters(screen).element().getBoundingClientRect()).toEqual(bar);
  });

  test("a redated entry stays where it was, until Refresh", async () => {
    seed();
    addBalanceAssertion("2026-02-15", "Assets:Bank", "100");
    const screen = await renderApp();
    const order = () =>
      grid(screen)
        .getByRole("row")
        .elements()
        .flatMap((row) =>
          row.querySelector('[aria-label="Edit balance of Assets:Bank"]')
            ? ["Assets:Bank"]
            : ["Fine", "Broken"].filter((n) => row.textContent.includes(n)),
        );
    await expect.poll(order).toEqual(["Fine", "Broken", "Assets:Bank"]);

    await grid(screen)
      .getByRole("row", { name: /Fine/ })
      .getByRole("button", { name: "Edit" })
      .click();
    const edit = screen.getByRole("dialog");
    await edit.getByLabelText("Date").fill("2026-02-01");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect.element(edit).not.toBeInTheDocument();

    await expect
      .element(grid(screen).getByText("2026-02-01"))
      .toHaveAttribute("title", KEPT);
    expect(order()).toEqual(["Fine", "Broken", "Assets:Bank"]);

    await note(screen).getByRole("button", { name: "Refresh" }).click();

    await expect.poll(order).toEqual(["Broken", "Assets:Bank", "Fine"]);
  });

  test("it stays where it was when the list loads again", async () => {
    seed();
    const screen = await renderApp();
    await grid(screen)
      .getByRole("row", { name: /Fine/ })
      .getByRole("button", { name: "Edit" })
      .click();
    const edit = screen.getByRole("dialog");
    await edit.getByLabelText("Date").fill("2026-03-01");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect.element(edit).not.toBeInTheDocument();
    await expect
      .element(grid(screen).getByText("2026-03-01"))
      .toHaveAttribute("title", KEPT);
    const lists = requests("GET", /^\/transactions$/);

    // Changed elsewhere: Broken's refused save loads the list again.
    worker.use(
      http.patch("/api/transactions/:id", () =>
        apiError(409, "ABORTED", "ETAG_MISMATCH", "Changed elsewhere."),
      ),
    );
    await screen.getByText("Broken", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Mended");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => lists.length).toBeGreaterThan(0);
    await expect
      .poll(() =>
        grid(screen)
          .getByRole("row", { name: /Fine|Broken/ })
          .elements()
          .map((row) => (row.textContent.includes("Fine") ? "Fine" : "Broken")),
      )
      .toEqual(["Fine", "Broken"]);
  });

  test("a save loads no list again: only the doctor's issues", async () => {
    seed();
    const screen = await renderApp();
    await expect.element(screen.getByText("Fine")).toBeVisible();
    const lists = requests(
      "GET",
      /^\/(transactions|balanceAssertions|attachments)$/,
    );
    const doctor = requests("POST", /^\/ledger:doctor$/);

    await screen.getByText("Fine", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Finer");
    await userEvent.keyboard("{Enter}");

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Finer");
    await expect.poll(() => doctor.length).toBe(1);
    await expect.element(screen.getByText("Finer")).toBeVisible();
    expect(lists).toEqual([]);
  });

  test("coming back to the window, or online, loads nothing again", async () => {
    seed();
    const screen = await renderApp();
    await expect.element(screen.getByText("Fine")).toBeVisible();
    const loads = requests("GET", /.*/);

    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    onTestFinished(() => {
      focusManager.setFocused(undefined);
    });

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(loads).toEqual([]);
  });

  test("edited again after Refresh, while its save is on its way, it shows", async () => {
    seed();
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      http.patch("/api/transactions/:id", async () => {
        await released;
      }),
    );
    const screen = await renderApp();
    await screen.getByText("Fine", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Finer");
    await userEvent.keyboard("{Enter}");
    await note(screen).getByRole("button", { name: "Refresh" }).click();
    // Loaded again before the save landed: as the server still has it.
    await expect
      .element(screen.getByText("Fine", { exact: true }))
      .toBeVisible();

    await screen.getByText("Fine", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Finest");
    await userEvent.keyboard("{Enter}");

    await expect.element(screen.getByText("Finest")).toBeVisible();
    const lists = requests("GET", /^\/transactions$/);
    release();
    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Finest");
    await expect.element(screen.getByText("Finest")).toBeVisible();
    expect(lists).toEqual([]);
  });

  test("it stays where the list on screen has it, whatever another filter saw", async () => {
    addAccount("Expenses:Food");
    addAccount("Expenses:Home");
    addTransaction("2026-03-05", "Alpha", [
      ["Assets:Bank", "-1"],
      ["Expenses:Home", "1"],
    ]);
    const coop = addTransaction("2026-03-03", "Coop", [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    addTransaction("2026-03-01", "Beta", [
      ["Assets:Bank", "-3"],
      ["Expenses:Home", "3"],
    ]);
    const screen = await renderApp({ url: "/?account_name=Expenses%3AFood" });
    await expect.element(screen.getByText("Coop")).toBeVisible();
    // Redated elsewhere meanwhile.
    coop.transaction_date = "2026-02-01";
    ledger.transactions.sort((a, b) =>
      b.transaction_date.localeCompare(a.transaction_date),
    );
    const payees = () =>
      grid(screen)
        .getByRole("row", { name: /Alpha|Beta|Coop/ })
        .elements()
        .flatMap((row) =>
          ["Alpha", "Beta", "Coop"].filter((n) => row.textContent.includes(n)),
        );
    await filters(screen).getByRole("button", { name: "Clear" }).click();
    await expect.poll(payees).toEqual(["Alpha", "Beta", "Coop"]);

    await screen.getByText("Coop", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Coop City");
    await userEvent.keyboard("{Enter}");

    await expect.element(screen.getByText("Coop City")).toBeVisible();
    expect(payees()).toEqual(["Alpha", "Beta", "Coop"]);
  });

  test("a filter change lets it go", async () => {
    seed();
    const screen = await renderApp({ url: "/?issues=1" });
    await fixBroken(screen);
    await expect.element(screen.getByText("Fixed")).toBeVisible();

    await filters(screen).getByLabelText("From").fill("2026-01-01");

    await expect.element(screen.getByText("Fixed")).not.toBeInTheDocument();
  });

  test("a transaction the server no longer lists stays, and edits show at once", async () => {
    addAccount("Expenses:Food");
    addAccount("Expenses:Home");
    addTransaction("2026-03-02", "Coop", [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    const screen = await renderApp({
      url: "/?account_name=Expenses%3AFood",
    });

    await grid(screen).getByText("Expenses:Food").click();
    await screen.getByLabelText("Edit account").fill("Expenses:Home");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(
        grid(screen).getByRole("row", { name: /Coop/ }).getByText("2026-03-02"),
      )
      .toHaveAttribute("title", KEPT);
    await expect.element(grid(screen).getByText("Expenses:Home")).toBeVisible();
    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Home");

    // Edited again, the new value shows before the server confirms it.
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      http.patch("/api/transactions/:id", async () => {
        await released;
      }),
    );
    await grid(screen).getByText("Expenses:Home").click();
    await screen.getByLabelText("Edit account").fill("Expenses:Food");
    await userEvent.keyboard("{Enter}");

    await expect.element(grid(screen).getByText("Expenses:Food")).toBeVisible();
    release();
    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.account_name)
      .toBe("Expenses:Food");
  });

  test("Refresh loads the list again, as the server has it", async () => {
    addAccount("Expenses:Food");
    addAccount("Expenses:Home");
    addTransaction("2026-03-02", "Coop", [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    const screen = await renderApp({
      url: "/?account_name=Expenses%3AFood",
    });
    await grid(screen).getByText("Expenses:Food").click();
    await screen.getByLabelText("Edit account").fill("Expenses:Home");
    await userEvent.keyboard("{Enter}");
    await expect.element(note(screen)).toMatchTextContent(/^1 entry edited/);
    const lists = requests("GET", /^\/transactions$/);

    await note(screen).getByRole("button", { name: "Refresh" }).click();

    await expect.element(screen.getByText("Coop")).not.toBeInTheDocument();
    expect(lists).toHaveLength(1);
  });

  test("a new transaction the filters leave out stays, marked", async () => {
    addAccount("Expenses:Food");
    addAccount("Expenses:Home");
    addTransaction("2026-03-02", "Coop", [
      ["Assets:Bank", "-2"],
      ["Expenses:Food", "2"],
    ]);
    const screen = await renderApp({
      url: "/?account_name=Expenses%3AFood",
    });
    await expect.element(screen.getByText("Coop")).toBeVisible();

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = screen.getByRole("dialog", { name: "New transaction" });
    await create.getByLabelText("Date").fill("2026-03-01");
    await create.getByLabelText("Payee").fill("Ikea");
    await create.getByLabelText("Posting 1 account").fill("Assets:Bank");
    await create.getByLabelText("Posting 1 amount").fill("-5");
    await create.getByLabelText("Posting 2 account").fill("Expenses:Home");
    await create.getByLabelText("Posting 2 amount").fill("5");
    await create.getByRole("button", { name: "Create" }).click();
    await expect.element(create).not.toBeInTheDocument();

    await expect
      .element(
        grid(screen).getByRole("row", { name: /Ikea/ }).getByText("2026-03-01"),
      )
      .toHaveAttribute("title", KEPT);
  });

  test("a balance dated out of the filters stays", async () => {
    addBalanceAssertion("2026-03-01", "Assets:Bank", "100");
    const screen = await renderApp({ url: "/?from_date=2026-03-01" });

    await grid(screen)
      .getByRole("button", { name: "Edit balance of Assets:Bank" })
      .click();
    const edit = screen.getByRole("dialog", { name: "Edit balance" });
    await edit.getByLabelText("Date").fill("2026-02-01");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect.element(edit).not.toBeInTheDocument();

    await expect
      .element(grid(screen).getByText("2026-02-01"))
      .toHaveAttribute("title", KEPT);
  });

  test("a deleted entry goes", async () => {
    seed();
    const screen = await renderApp({ url: "/?issues=1" });
    await fixBroken(screen);
    await expect.element(screen.getByText("Fixed")).toBeVisible();

    await grid(screen)
      .getByRole("row", { name: /Fixed/ })
      .getByRole("button", { name: "Edit" })
      .click();
    const edit = screen.getByRole("dialog");
    await edit.getByRole("button", { name: "Delete" }).click();
    await edit.getByRole("button", { name: "Delete transaction" }).click();

    await expect.element(screen.getByText("Fixed")).not.toBeInTheDocument();
    expect(note(screen).query()).toBeNull();
  });

  test("once let go, a list never shows what it was before the save", async () => {
    seed();
    const screen = await renderApp();
    await screen.getByText("Fine", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Finer");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Finer");
    // From now on the list takes its time to load.
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      http.get("/api/transactions", async () => {
        await released;
      }),
    );
    const lastImport = filters(screen).getByRole("button", {
      name: "Last import",
    });

    await lastImport.click();
    await lastImport.click();

    // Loading again: the cached pages, as before the save, are not shown.
    await expect
      .element(screen.getByText("Fine", { exact: true }))
      .not.toBeInTheDocument();
    release();
    await expect.element(screen.getByText("Finer")).toBeVisible();
  });

  test("a save answered after the filters changed stays out of the new view", async () => {
    seed();
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    worker.use(
      http.patch("/api/transactions/:id", async () => {
        await released;
      }),
    );
    const screen = await renderApp();
    await screen.getByText("Fine", { exact: true }).click();
    await screen.getByLabelText("Edit payee").fill("Finer");
    await userEvent.keyboard("{Enter}");

    // Not in the last import.
    await filters(screen).getByRole("button", { name: "Last import" }).click();
    release();

    await expect.poll(() => ledger.transactions[0]?.payee).toBe("Finer");
    await expect
      .element(grid(screen).getByText("Finer"))
      .not.toBeInTheDocument();
    expect(note(screen).query()).toBeNull();
  });

  test("an entry moved past the loaded pages stays where it was, once", async () => {
    seedPages();
    const screen = await renderApp();
    const first = ledger.transactions[0]?.payee ?? "";
    await expect.element(screen.getByText(first)).toBeVisible();

    // Older than every loaded one: the server lists it on a later page.
    await grid(screen)
      .getByRole("row", { name: new RegExp(first) })
      .getByRole("button", { name: "Edit" })
      .click();
    const edit = screen.getByRole("dialog");
    await edit.getByLabelText("Date").fill("2001-01-01");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect.element(edit).not.toBeInTheDocument();

    await expect
      .element(firstLine(screen).getByText("2001-01-01"))
      .toHaveAttribute("title", KEPT);
    await loadAll(screen);
    expect(screen.getByText(first, { exact: true }).elements()).toHaveLength(1);
    await expect.element(firstLine(screen)).toMatchTextContent(first);
  });

  test("a new one older than every loaded one shows on top", async () => {
    seedPages();
    const screen = await renderApp();
    await expect
      .element(screen.getByText(ledger.transactions[0]?.payee ?? ""))
      .toBeVisible();

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = screen.getByRole("dialog", { name: "New transaction" });
    await create.getByLabelText("Date").fill("2001-01-01");
    await create.getByLabelText("Payee").fill("Ikea");
    await create.getByLabelText("Posting 1 account").fill("Assets:Bank");
    await create.getByLabelText("Posting 1 amount").fill("-5");
    await create.getByLabelText("Posting 2 account").fill("Expenses:Food");
    await create.getByLabelText("Posting 2 amount").fill("5");
    await create.getByRole("button", { name: "Create" }).click();
    await expect.element(create).not.toBeInTheDocument();

    await expect.element(firstLine(screen)).toMatchTextContent("Ikea");
    await expect
      .element(firstLine(screen).getByText("2001-01-01"))
      .toHaveAttribute("title", KEPT);
    await loadAll(screen);
    expect(screen.getByText("Ikea", { exact: true }).elements()).toHaveLength(
      1,
    );
    await expect.element(firstLine(screen)).toMatchTextContent("Ikea");
  });
});

/** More transactions than a page holds, newest first. */
function seedPages() {
  for (let i = 0; i < 150; i++) {
    const day = String(1 + (i % 28)).padStart(2, "0");
    const month = String(12 - Math.floor(i / 28)).padStart(2, "0");
    addTransaction(`2025-${month}-${day}`, `Payee ${String(i)}`, [
      ["Assets:Bank", "-1"],
      ["Expenses:Food", "1"],
    ]);
  }
  ledger.transactions.sort((a, b) =>
    b.transaction_date.localeCompare(a.transaction_date),
  );
}

/** The journal's first line, under the column headers. */
const firstLine = (screen: Screen) => grid(screen).getByRole("row").nth(1);

/** Scrolls until every page is in: the count has no "+". */
async function loadAll(screen: Screen) {
  const list = grid(screen).element();
  await expect
    .poll(() => {
      list.scrollTop = list.scrollHeight;
      return screen.getByText(/^\d+ transactions$/).query();
    })
    .not.toBeNull();
}
