import { describe, expect, test } from "vitest";
import { setDefaultCurrency, setPriceDecimals } from "../../lib/preferences";
import { addCommodity, addPrice, ledger } from "../../testing/mocks/ledger";
import { renderApp, requests } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;
const grid = (screen: Screen) => screen.getByRole("grid", { name: "Prices" });
const rows = (screen: Screen) =>
  grid(screen)
    .getByRole("row")
    .elements()
    .slice(1) // the header
    .map((row) => row.textContent);
const dialog = (screen: Screen, name: string) =>
  screen.getByRole("dialog", { name });

describe("Prices", () => {
  test("the sidebar opens the prices, newest first", async () => {
    addPrice("2026-01-05", "VTI", "250.10", "USD");
    addPrice("2026-03-02", "VTI", "261.5", "USD");
    addPrice("2026-02-01", "USD", "0.9");
    const screen = await renderApp();

    await screen
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Prices" })
      .click();

    await expect
      .element(screen.getByRole("heading", { name: "Prices" }))
      .toBeVisible();
    await expect.element(screen.getByText("3 prices")).toBeVisible();
    expect(rows(screen)).toEqual([
      "2026-03-02VTI261.50 USDEdit",
      "2026-02-01USD0.90 CHFEdit",
      "2026-01-05VTI250.10 USDEdit",
    ]);
  });

  test("the commodity and the dates filter the prices", async () => {
    addCommodity("USD");
    addCommodity("VTI");
    addPrice("2025-12-31", "VTI", "250", "USD");
    addPrice("2026-01-05", "VTI", "251", "USD");
    addPrice("2026-02-01", "USD", "0.9");
    const screen = await renderApp({ url: "/prices" });
    await expect.element(screen.getByText("3 prices")).toBeVisible();

    await screen.getByRole("combobox", { name: "Commodity" }).fill("VTI");
    await expect.element(screen.getByText("2 prices")).toBeVisible();
    await screen.getByLabelText("From").fill("2026-01-01");

    await expect.element(screen.getByText("1 price")).toBeVisible();
    expect(rows(screen)).toEqual(["2026-01-05VTI251.00 USDEdit"]);

    await screen.getByRole("button", { name: "Clear" }).click();
    await expect.element(screen.getByText("3 prices")).toBeVisible();
  });

  test("more prices load as the list is scrolled", async () => {
    for (let day = 0; day < 150; day++) {
      const date = new Date(Date.UTC(2026, 0, 1 + day));
      addPrice(date.toISOString().slice(0, 10), "VTI", "250", "USD");
    }
    const screen = await renderApp({ url: "/prices" });
    await expect.element(screen.getByText("100+ prices")).toBeVisible();

    const list = grid(screen).element();
    await expect
      .poll(() => {
        list.scrollTop = list.scrollHeight;
        return screen.getByText("150 prices").query();
      })
      .not.toBeNull();
    expect(rows(screen).at(-1)).toMatch(/^2026-01-01/);
  });

  test("a price is edited from its row", async () => {
    addPrice("2026-03-02", "VTI", "261.5", "USD");
    const screen = await renderApp({ url: "/prices" });

    await screen
      .getByRole("button", { name: "Edit the price of VTI on 2026-03-02" })
      .click();
    const edit = dialog(screen, "Edit price");
    await expect.element(edit.getByLabelText("Commodity")).toHaveValue("VTI");
    await edit.getByLabelText("Amount").fill("262");
    await edit.getByRole("button", { name: "Save" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.prices[0]).toMatchObject({
      price_date: "2026-03-02",
      base_symbol: "VTI",
      quote: { amount: "262", symbol: "USD" },
    });
    await expect
      .poll(() => rows(screen))
      .toEqual(["2026-03-02VTI262.00 USDEdit"]);
  });

  test("a price edited under filters stays, marked, until refreshed", async () => {
    addPrice("2026-03-02", "VTI", "261.5", "USD");
    addCommodity("VXUS");
    const screen = await renderApp({ url: "/prices?commodity=VTI" });
    await expect.poll(() => rows(screen)).toHaveLength(1);
    const lists = requests("GET", /^\/prices$/);

    await screen
      .getByRole("button", { name: "Edit the price of VTI on 2026-03-02" })
      .click();
    const edit = dialog(screen, "Edit price");
    await edit.getByLabelText("Commodity").fill("VXUS");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect.element(edit).not.toBeInTheDocument();

    const filters = screen.getByRole("search", { name: "Filters" });
    await expect
      .element(filters.getByRole("status"))
      .toMatchTextContent(/^1 entry edited since filtering/);
    await expect
      .element(grid(screen).getByText("2026-03-02"))
      .toHaveAttribute("title", "Edited since filtering");
    await expect
      .poll(() => rows(screen))
      .toEqual(["2026-03-02VXUS261.50 USDEdit"]);
    // Only the saved price changed: no list was loaded.
    expect(lists).toEqual([]);

    await filters.getByRole("button", { name: "Refresh" }).click();
    await expect.poll(() => rows(screen)).toEqual([]);
    expect(lists).toHaveLength(1);
  });

  test("the list shows the decimals chosen in the settings; the dialog the whole price", async () => {
    setPriceDecimals(4);
    addPrice("2026-03-01", "USD", "0.89123456");
    const screen = await renderApp({ url: "/prices" });

    await expect.element(screen.getByText("1 price")).toBeVisible();
    expect(rows(screen)).toEqual(["2026-03-01USD0.8912 CHFEdit"]);
    await screen
      .getByRole("button", { name: "Edit the price of USD on 2026-03-01" })
      .click();

    await expect
      .element(dialog(screen, "Edit price").getByLabelText("Amount"))
      .toHaveValue("0.89123456");
  });

  test("a new price is in the default currency, dated today", async () => {
    setDefaultCurrency("CHF");
    const screen = await renderApp({ url: "/prices" });

    await screen.getByRole("button", { name: "New", exact: true }).click();
    const create = dialog(screen, "New price");
    await create.getByLabelText("Commodity").fill("VWRL");
    await create.getByLabelText("Amount").fill("118.40");
    await create.getByRole("button", { name: "Create" }).click();

    await expect.element(create).not.toBeInTheDocument();
    expect(ledger.prices).toEqual([
      expect.objectContaining({
        price_date: new Date().toLocaleDateString("sv"),
        base_symbol: "VWRL",
        quote: { amount: "118.40", symbol: "CHF" },
      }),
    ]);
  });

  test("a price that is not a number is not sent", async () => {
    addPrice("2026-03-02", "VTI", "261.5", "USD");
    const screen = await renderApp({ url: "/prices" });

    await screen
      .getByRole("button", { name: "Edit the price of VTI on 2026-03-02" })
      .click();
    const edit = dialog(screen, "Edit price");
    await edit.getByLabelText("Amount").fill("abc");
    await edit.getByRole("button", { name: "Save" }).click();

    await expect
      .element(edit.getByRole("alert"))
      .toHaveTextContent("The price is a number, like 118.40.");
    expect(ledger.prices[0]?.quote.amount).toBe("261.5");
  });

  test("a price is deleted after confirming", async () => {
    addPrice("2026-03-01", "VTI", "260", "USD");
    addPrice("2026-03-02", "VTI", "261.5", "USD");
    const screen = await renderApp({ url: "/prices" });

    await screen
      .getByRole("button", { name: "Edit the price of VTI on 2026-03-01" })
      .click();
    const edit = dialog(screen, "Edit price");
    await edit.getByRole("button", { name: "Delete" }).click();
    await edit.getByRole("button", { name: "Delete price" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.prices.map((p) => p.price_date)).toEqual(["2026-03-02"]);
    await expect.element(screen.getByText("1 price")).toBeVisible();
  });
});
