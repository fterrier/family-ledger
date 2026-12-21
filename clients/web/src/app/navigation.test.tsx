import { expect, test } from "vitest";
import { renderApp } from "../testing/test-utils";

test("the sidebar leads to the ledger and to settings", async () => {
  const screen = await renderApp({ url: "/settings" });
  const nav = screen.getByRole("navigation", { name: "Main" });

  await nav.getByRole("link", { name: "Ledger" }).click();

  await expect
    .element(screen.getByText("No transactions match these filters."))
    .toBeVisible();
  await expect
    .element(nav.getByRole("link", { name: "Settings" }))
    .toBeVisible();
});
