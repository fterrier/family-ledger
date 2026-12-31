import { http } from "msw";
import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { apiError } from "../../testing/mocks/handlers";
import { addImporter, ledger } from "../../testing/mocks/ledger";
import { renderApp, worker } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;
const dialog = (screen: Screen, name: string) =>
  screen.getByRole("dialog", { name });
const rows = (screen: Screen) =>
  screen
    .getByRole("grid", { name: "Importers" })
    .getByRole("row")
    .elements()
    .slice(1) // the header
    .map((row) => row.textContent);

const statement = new File(["{1:F01...}"], "march.sta");

function mt940() {
  return addImporter("mt940", "MT940", {
    file_descriptors: [
      {
        name: "file",
        label: "MT940 file",
        description: "MT940 bank statement file",
        accept: [".sta", ".txt"],
        required: true,
      },
    ],
  });
}

function prices() {
  return addImporter("prices", "Prices", {
    schema: {
      type: "object",
      required: ["date"],
      properties: {
        date: {
          type: "string",
          format: "date",
          description: "Date to fetch prices for (YYYY-MM-DD).",
        },
      },
    },
  });
}

async function openImport(screen: Screen, name: string) {
  await screen.getByRole("button", { name: `Import with ${name}` }).click();
  return dialog(screen, `Import with ${name}`);
}

describe("Import", () => {
  test("the sidebar opens the importers, with the files each takes", async () => {
    mt940();
    prices();
    const screen = await renderApp();

    await screen
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Import" })
      .click();

    await expect
      .element(screen.getByRole("heading", { name: "Import" }))
      .toBeVisible();
    await expect.element(screen.getByText("2 importers")).toBeVisible();
    expect(rows(screen)).toEqual([
      "MT940MT940 fileEditImport",
      "PricesNo fileEditImport",
    ]);
  });

  test("an import sends the chosen file and shows what it did", async () => {
    mt940();
    ledger.importResult = {
      entities: {
        transactions: {
          created: 12,
          duplicate: 3,
          errors: { count: 1, examples: ["Line 40: no amount"] },
        },
        balance_assertions: { created: 2, duplicate: 0 },
      },
      warnings: ["Unknown IBAN CH93 0076 2011 6238 5295 7"],
    };
    const screen = await renderApp({ url: "/import" });

    const run = await openImport(screen, "MT940");
    const importButton = run.getByRole("button", { name: "Import" });
    await expect.element(importButton).toBeDisabled();
    await userEvent.upload(run.getByLabelText("MT940 file"), statement);
    await importButton.click();

    await expect
      .element(run.getByRole("status"))
      .toHaveTextContent("Imported.");
    expect(ledger.imports).toEqual([
      {
        importer: "mt940",
        files: { file: "march.sta" },
        config_override: null,
      },
    ]);
    await expect.element(run.getByText("Transactions")).toBeVisible();
    await expect
      .element(run.getByText("12 created · 3 duplicates · 1 error"))
      .toBeVisible();
    await expect.element(run.getByText("Line 40: no amount")).toBeVisible();
    await expect
      .element(run.getByText("2 created · 0 duplicates · 0 errors"))
      .toBeVisible();
    await expect
      .element(run.getByText("Unknown IBAN CH93 0076 2011 6238 5295 7"))
      .toBeVisible();

    await run.getByRole("button", { name: "Done" }).click();
    await expect.element(run).not.toBeInTheDocument();
  });

  test("the result opens the ledger on what was imported", async () => {
    mt940();
    ledger.importResult = {
      entities: { transactions: { created: 1, duplicate: 0 } },
    };
    const screen = await renderApp({ url: "/import" });

    const run = await openImport(screen, "MT940");
    await userEvent.upload(run.getByLabelText("MT940 file"), statement);
    await run.getByRole("button", { name: "Import" }).click();
    await run.getByRole("button", { name: "Show in the ledger" }).click();

    await expect
      .element(screen.getByRole("heading", { name: "Ledger" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Last import" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  test("an option the importer requires is asked for: the prices' date", async () => {
    prices();
    ledger.importResult = {
      entities: { prices: { created: 4, duplicate: 0 } },
    };
    const screen = await renderApp({ url: "/import" });

    const run = await openImport(screen, "Prices");
    await expect
      .element(run.getByRole("button", { name: "Import" }))
      .toBeDisabled();
    await run.getByLabelText("Date").fill("2026-03-02");
    await run.getByRole("button", { name: "Import" }).click();

    await expect
      .element(run.getByText("4 created · 0 duplicates · 0 errors"))
      .toBeVisible();
    expect(ledger.imports).toEqual([
      {
        importer: "prices",
        files: {},
        config_override: { date: "2026-03-02" },
      },
    ]);
  });

  test("what the server refuses is shown, and the dialog stays open", async () => {
    mt940();
    worker.use(
      http.post(/\/api\/importers\/mt940:import$/, () =>
        apiError(
          400,
          "INVALID_ARGUMENT",
          "INVALID_FILE",
          "Not an MT940 statement.",
        ),
      ),
    );
    const screen = await renderApp({ url: "/import" });

    const run = await openImport(screen, "MT940");
    await userEvent.upload(run.getByLabelText("MT940 file"), statement);
    await run.getByRole("button", { name: "Import" }).click();

    await expect
      .element(run.getByRole("alert"))
      .toHaveTextContent("Not an MT940 statement.");
    await expect
      .element(run.getByRole("button", { name: "Import" }))
      .toBeEnabled();
  });
});
