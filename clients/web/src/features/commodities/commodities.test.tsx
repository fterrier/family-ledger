import { http } from "msw";
import { describe, expect, test } from "vitest";
import { apiError } from "../../testing/mocks/handlers";
import { addCommodity, ledger } from "../../testing/mocks/ledger";
import { renderApp, requests, worker } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;
const dialog = (screen: Screen, name: string) =>
  screen.getByRole("dialog", { name });
const row = (screen: Screen, symbol: string) =>
  screen
    .getByRole("grid", { name: "Commodities" })
    .getByRole("row")
    .filter({ hasText: symbol });

describe("Commodities", () => {
  test("the sidebar opens the commodities, with their tickers", async () => {
    addCommodity("CHF");
    addCommodity("VTI", "VTI");
    addCommodity("VWRL", "VWRL.SW");
    const screen = await renderApp();

    await screen
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Commodities" })
      .click();

    await expect
      .element(screen.getByRole("heading", { name: "Commodities" }))
      .toBeVisible();
    await expect.element(screen.getByText("3 commodities")).toBeVisible();
    await expect.element(row(screen, "VWRL")).toMatchTextContent(/VWRL\.SW/);
    await expect.element(row(screen, "CHF")).toMatchTextContent(/^CHF/);
  });

  test("a row is edited from its Edit button, like a ledger line", async () => {
    addCommodity("VWRL");
    const screen = await renderApp({ url: "/commodities" });

    await row(screen, "VWRL")
      .getByRole("button", { name: "Edit commodity VWRL" })
      .click();
    const edit = dialog(screen, "Edit commodity");
    await expect.element(edit.getByLabelText("Symbol")).toHaveValue("VWRL");
    await edit.getByLabelText("Ticker").fill("VWRL.SW");
    const lists = requests("GET", /^\/commodities$/);
    await edit.getByRole("button", { name: "Save" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.commodities[0]).toMatchObject({
      symbol: "VWRL",
      ticker: "VWRL.SW",
    });
    await expect.element(row(screen, "VWRL")).toMatchTextContent(/VWRL\.SW/);
    // Only the saved commodity changed: no list was loaded.
    expect(lists).toEqual([]);
  });

  test("a new commodity is created; without a ticker it has none", async () => {
    addCommodity("CHF");
    const screen = await renderApp({ url: "/commodities" });

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = dialog(screen, "New commodity");
    await create.getByLabelText("Symbol").fill("EUR");
    await create.getByRole("button", { name: "Create" }).click();

    await expect.element(create).not.toBeInTheDocument();
    expect(ledger.commodities.at(-1)).toMatchObject({
      symbol: "EUR",
      ticker: null,
    });
    await expect.element(row(screen, "EUR")).toBeVisible();
  });

  test("a new commodity takes its place by symbol", async () => {
    addCommodity("AAPL");
    addCommodity("VT");
    const screen = await renderApp({ url: "/commodities" });

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = dialog(screen, "New commodity");
    await create.getByLabelText("Symbol").fill("CHF");
    await create.getByRole("button", { name: "Create" }).click();
    await expect.element(create).not.toBeInTheDocument();

    await expect
      .poll(() =>
        screen
          .getByRole("grid", { name: "Commodities" })
          .getByRole("row")
          .elements()
          .slice(1)
          .map((r) => r.querySelector('[role="gridcell"]')?.textContent),
      )
      .toEqual(["AAPL", "CHF", "VT"]);
  });

  test("a commodity is deleted after confirming", async () => {
    addCommodity("CHF");
    addCommodity("OLD");
    const screen = await renderApp({ url: "/commodities" });

    await screen.getByRole("button", { name: "Edit commodity OLD" }).click();
    const edit = dialog(screen, "Edit commodity");
    await edit.getByRole("button", { name: "Delete" }).click();
    const lists = requests("GET", /^\/commodities$/);
    await edit.getByRole("button", { name: "Delete commodity" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.commodities.map((c) => c.symbol)).toEqual(["CHF"]);
    await expect.element(row(screen, "OLD")).not.toBeInTheDocument();
    expect(lists).toEqual([]);
  });

  test("what the server refuses is shown, and the dialog stays open", async () => {
    addCommodity("CHF");
    worker.use(
      http.post("/api/commodities", () =>
        apiError(
          409,
          "ALREADY_EXISTS",
          "COMMODITY_EXISTS",
          "This commodity already exists.",
        ),
      ),
    );
    const screen = await renderApp({ url: "/commodities" });

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = dialog(screen, "New commodity");
    await create.getByLabelText("Symbol").fill("CHF");
    await create.getByRole("button", { name: "Create" }).click();

    await expect
      .element(create.getByRole("alert"))
      .toHaveTextContent("This commodity already exists.");
    expect(ledger.commodities).toHaveLength(1);
  });
});
