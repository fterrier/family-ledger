import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addTransaction, ledger } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;

const grid = (screen: Screen) =>
  screen.getByRole("grid", { name: "Transactions" });
const rowOf = (screen: Screen, name: RegExp) =>
  grid(screen).getByRole("row", { name });
const postingsOf = () =>
  ledger.transactions[0]?.postings.map((p) => [p.account_name, p.units.amount]);
const activeText = () =>
  document.querySelector('[aria-current="true"]')?.textContent ?? null;

function migros() {
  return addTransaction("2026-03-01", "Migros", [
    ["Assets:Bank", "-100"],
    ["Expenses:Food", "100"],
  ]);
}

async function split(screen: Screen, row: RegExp, amount: string) {
  await rowOf(screen, row).getByRole("button", { name: "Split" }).click();
  await screen.getByLabelText("Amount to split off").fill(amount);
  await userEvent.keyboard("{Enter}");
}

describe("Split", () => {
  test("carves an amount off a posting into a new unassigned one", async () => {
    migros();
    const screen = await renderApp();

    await split(screen, /Expenses:Food/, "30");

    await expect.poll(postingsOf).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "70"],
      [null, "30"],
    ]);
    await expect
      .element(rowOf(screen, /Unassigned/))
      .toMatchTextContent(/30\.00 CHF/);
    // Ready to categorize what was split off.
    expect(activeText()).toBe("Unassigned");
  });

  test("the amount takes the posting's sign", async () => {
    migros();
    const screen = await renderApp();

    await split(screen, /Assets:Bank/, "30");

    await expect.poll(postingsOf).toEqual([
      ["Assets:Bank", "-70"],
      [null, "-30"],
      ["Expenses:Food", "100"],
    ]);
  });

  test("refuses only what is not a number; the server decides the rest", async () => {
    migros();
    const screen = await renderApp();

    await split(screen, /Expenses:Food/, "abc");
    await expect
      .element(screen.getByRole("alert"))
      .toMatchTextContent(/Enter an amount to split off, like 30, not "abc"\./);
    expect(ledger.transactions[0]?.etag).toBe('"1"');

    await screen.getByLabelText("Amount to split off").fill("150");
    await userEvent.keyboard("{Enter}");

    await expect.poll(postingsOf).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "-50"],
      [null, "150"],
    ]);
  });

  test("s splits the posting under the cursor; Escape cancels", async () => {
    migros();
    const screen = await renderApp();
    await expect.element(screen.getByText("Migros")).toBeVisible();
    grid(screen).element().focus();

    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}s");
    await expect
      .element(screen.getByLabelText("Amount to split off"))
      .toHaveFocus();
    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByLabelText("Amount to split off"))
      .not.toBeInTheDocument();
    expect(activeText()).toBe("Expenses:Food");
  });

  test("a split can be undone", async () => {
    migros();
    const screen = await renderApp();
    await split(screen, /Expenses:Food/, "30");
    await expect.poll(postingsOf).toHaveLength(3);

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect.poll(postingsOf).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "100"],
    ]);
  });

  test("a transaction changed elsewhere is not split", async () => {
    migros();
    const screen = await renderApp();
    await expect.element(screen.getByText("Migros")).toBeVisible();
    const stored = ledger.transactions[0];
    if (stored) stored.etag = '"99"';

    await split(screen, /Expenses:Food/, "30");

    await expect
      .element(screen.getByRole("alert"))
      .toMatchTextContent(/Could not split Migros/);
    expect(postingsOf()).toHaveLength(2);
  });
});

describe("Unsplit", () => {
  test("merges a posting back into the matching one", async () => {
    addTransaction("2026-03-01", "Migros", [
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "70"],
      [null, "30"],
    ]);
    const screen = await renderApp();

    await rowOf(screen, /Unassigned/)
      .getByRole("button", { name: "Unsplit" })
      .click();

    await expect.poll(postingsOf).toEqual([
      ["Assets:Bank", "-100"],
      ["Expenses:Food", "100"],
    ]);
  });

  test("is not offered on a two-posting transaction", async () => {
    migros();
    const screen = await renderApp();
    await expect.element(screen.getByText("Migros")).toBeVisible();

    expect(
      grid(screen).getByRole("button", { name: "Unsplit" }).query(),
    ).toBeNull();
  });
});

describe("What stays out of inline editing", () => {
  test("amounts are read-only, and postings are not added or removed", async () => {
    migros();
    const screen = await renderApp();

    await rowOf(screen, /Expenses:Food/)
      .getByText("100.00")
      .click();

    expect(document.querySelector("input[aria-label^='Edit']")).toBeNull();
    for (const name of ["Add posting", "Remove posting"]) {
      expect(grid(screen).getByRole("button", { name }).query()).toBeNull();
    }
  });
});

describe("Posting narration", () => {
  test("is added and edited in place", async () => {
    migros();
    const screen = await renderApp();

    await rowOf(screen, /Expenses:Food/)
      .getByRole("button", { name: "Add narration" })
      .click();
    await screen.getByLabelText("Edit narration").fill("weekly shop");
    await userEvent.keyboard("{Enter}");

    await expect
      .poll(() => ledger.transactions[0]?.postings[1]?.narration)
      .toBe("weekly shop");
    await expect
      .element(rowOf(screen, /Expenses:Food/))
      .toMatchTextContent(/weekly shop/);
  });

  test("is not offered on an unassigned posting", async () => {
    addTransaction("2026-03-01", "Coop", [
      ["Assets:Bank", "-20"],
      [null, "20"],
    ]);
    const screen = await renderApp();
    await expect.element(rowOf(screen, /Unassigned/)).toBeVisible();

    expect(
      rowOf(screen, /Unassigned/)
        .getByRole("button", { name: "Add narration" })
        .query(),
    ).toBeNull();
  });
});
