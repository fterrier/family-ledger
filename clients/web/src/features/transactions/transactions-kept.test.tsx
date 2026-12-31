import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import {
  addAccount,
  addBalanceAssertion,
  addTransaction,
  ledger,
} from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
const filters = (screen: Screen) =>
  screen.getByRole("search", { name: "Filters" });
const KEPT = "Edited: no longer matches the filters";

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

describe("An entry edited out of the filters", () => {
  test("stays, its date in italics, until the list is refreshed", async () => {
    seed();
    const screen = await renderApp({ url: "/?issues=1" });
    await expect.element(screen.getByText("Broken")).toBeVisible();

    await fixBroken(screen);

    await expect
      .element(filters(screen).getByRole("status"))
      .toMatchTextContent(/^1 edited entry no longer matches/);
    const date = grid(screen)
      .getByRole("row", { name: /Fixed/ })
      .getByText("2026-03-02");
    await expect.element(date).toHaveAttribute("title", KEPT);
    await expect.element(date).toHaveStyle("font-style: italic");

    await filters(screen).getByRole("button", { name: "Refresh" }).click();

    await expect.element(screen.getByText("Fixed")).not.toBeInTheDocument();
    await expect
      .element(filters(screen).getByRole("status"))
      .not.toBeInTheDocument();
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
    await expect
      .element(filters(screen).getByRole("status"))
      .toMatchTextContent(/^1 edited entry no longer matches/);
  });

  test("an entry that still matches is not marked", async () => {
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

    await expect.element(screen.getByText("Still broken")).toBeVisible();
    await expect.poll(() => ledger.transactions[1]?.payee).toBe("Still broken");
    await expect
      .element(
        grid(screen)
          .getByRole("row", { name: /Still broken/ })
          .getByText("2026-03-02"),
      )
      .not.toHaveAttribute("title", KEPT);
    expect(filters(screen).getByRole("status").query()).toBeNull();
  });

  test("a filter change lets it go", async () => {
    seed();
    const screen = await renderApp({ url: "/?issues=1" });
    await fixBroken(screen);
    await expect.element(screen.getByText("Fixed")).toBeVisible();

    await filters(screen).getByLabelText("From").fill("2026-01-01");

    await expect.element(screen.getByText("Fixed")).not.toBeInTheDocument();
  });

  test("a transaction the server no longer lists stays", async () => {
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
    expect(filters(screen).getByRole("status").query()).toBeNull();
  });
});
