import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import { getDefaultCurrency, getPriceDecimals } from "../../lib/preferences";
import { getToken } from "../../lib/token";
import { addCommodity } from "../../testing/mocks/ledger";
import { renderApp, TEST_TOKEN, worker } from "../../testing/test-utils";

describe("Settings", () => {
  test("sends a first-time visitor to settings to enter the API token", async () => {
    const screen = await renderApp({ url: "/", token: null });

    await expect
      .element(screen.getByRole("heading", { name: "Settings" }))
      .toBeVisible();
    await expect.element(screen.getByLabelText("API token")).toBeVisible();
  });

  test("connecting with a valid token stores it and opens transactions", async () => {
    const screen = await renderApp({ url: "/settings", token: null });

    await screen.getByLabelText("API token").fill(TEST_TOKEN);
    await screen.getByRole("button", { name: "Connect" }).click();

    await expect
      .element(screen.getByRole("heading", { name: "Ledger" }))
      .toBeVisible();
    expect(getToken()).toBe(TEST_TOKEN);
  });

  test("an invalid token is rejected and not stored", async () => {
    const screen = await renderApp({ url: "/settings", token: null });

    await screen.getByLabelText("API token").fill("wrong-token");
    await screen.getByRole("button", { name: "Connect" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("The API rejected this token.");
    expect(getToken()).toBeNull();
  });

  test("an unreachable API is reported", async () => {
    worker.use(http.get("/api/accounts", () => HttpResponse.error()));
    const screen = await renderApp({ url: "/settings", token: null });

    await screen.getByLabelText("API token").fill(TEST_TOKEN);
    await screen.getByRole("button", { name: "Connect" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Cannot reach the API.");
  });

  test("disconnecting forgets the token", async () => {
    const screen = await renderApp({ url: "/settings" });

    await screen.getByRole("button", { name: "Disconnect" }).click();

    await expect.element(screen.getByLabelText("API token")).toBeVisible();
    expect(getToken()).toBeNull();
  });

  test("the default currency of new entries is one of the ledger's commodities, kept in this browser", async () => {
    addCommodity("CHF");
    addCommodity("EUR");
    const screen = await renderApp({ url: "/settings" });

    const select = screen.getByLabelText("Default currency");
    await expect.element(select).toHaveValue("");
    await expect
      .element(screen.getByRole("option", { name: "Not set" }))
      .toBeInTheDocument();
    await expect
      .element(screen.getByRole("option", { name: "EUR" }))
      .toBeInTheDocument();
    await select.selectOptions("EUR");

    expect(getDefaultCurrency()).toBe("EUR");
  });

  test("the decimals of the prices list are chosen here, 2 until then", async () => {
    const screen = await renderApp({ url: "/settings" });

    const select = screen.getByLabelText("Price decimals");
    await expect.element(select).toHaveValue("2");
    await select.selectOptions("6");

    expect(getPriceDecimals()).toBe(6);
  });
});
