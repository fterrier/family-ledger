import { describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { addAccount, addImporter, ledger } from "../../testing/mocks/ledger";
import { renderApp } from "../../testing/test-utils";

type Screen = Awaited<ReturnType<typeof renderApp>>;
const dialog = (screen: Screen, name: string) =>
  screen.getByRole("dialog", { name });

/** An MT940-like importer: a map of IBANs to accounts, a choice, a text. */
function mt940() {
  addAccount("Assets:ZKB");
  addAccount("Assets:Post");
  return addImporter("mt940", "MT940", {
    file_descriptors: [
      { name: "file", label: "MT940 file", accept: [], required: true },
    ],
    schema: {
      type: "object",
      properties: {
        account_mappings: {
          type: "object",
          additionalProperties: {
            type: "string",
            "x-resource-type": "account",
          },
          default: {},
          description: "Map IBANs to accounts.",
        },
        payee_format: {
          type: "string",
          enum: ["generic", "zkb"],
          default: "generic",
        },
        provider_prefix: { type: "string", default: "mt940" },
      },
    },
    config: {
      payee_format: "zkb",
      account_mappings: { CH93: "accounts/acc-1" },
    },
  });
}

describe("Importer settings", () => {
  test("the import dialog shows the settings at their current values", async () => {
    mt940();
    const screen = await renderApp({ url: "/import" });

    await screen.getByRole("button", { name: "Import with MT940" }).click();
    const run = dialog(screen, "Import with MT940");

    await expect.element(run.getByLabelText("Payee format")).toHaveValue("zkb");
    await expect
      .element(run.getByLabelText("Provider prefix"))
      .toHaveValue("mt940");
    await expect
      .element(run.getByLabelText("Account mappings 1 key"))
      .toHaveValue("CH93");
    await expect
      .element(run.getByLabelText("Account mappings 1", { exact: true }))
      .toHaveValue("Assets:ZKB");
    await expect.element(run.getByText("Map IBANs to accounts.")).toBeVisible();
  });

  test("a setting changed in the import dialog is for that run only", async () => {
    mt940();
    const screen = await renderApp({ url: "/import" });

    await screen.getByRole("button", { name: "Import with MT940" }).click();
    const run = dialog(screen, "Import with MT940");
    await run.getByLabelText("Provider prefix").fill("zkb");
    await userEvent.upload(
      run.getByLabelText("MT940 file"),
      new File(["x"], "march.sta"),
    );
    await run.getByRole("button", { name: "Import" }).click();

    await expect.element(run.getByRole("status")).toBeVisible();
    expect(ledger.imports[0]?.config_override).toEqual({
      provider_prefix: "zkb",
    });
    expect(ledger.importers[0]?.config).toEqual({
      payee_format: "zkb",
      account_mappings: { CH93: "accounts/acc-1" },
    });
  });

  test("Edit stores the settings, leaving out those at their default", async () => {
    mt940();
    const screen = await renderApp({ url: "/import" });

    await screen
      .getByRole("button", { name: "Edit the settings of MT940" })
      .click();
    const edit = dialog(screen, "Edit MT940 settings");
    await edit.getByLabelText("Payee format").selectOptions("generic");
    await edit.getByLabelText("Account mappings: add a key").fill("CH44");
    await edit
      .getByLabelText("Account mappings 2", { exact: true })
      .fill("Assets:Post");
    await edit.getByRole("button", { name: "Save" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.importers[0]?.config).toEqual({
      account_mappings: { CH93: "accounts/acc-1", CH44: "accounts/acc-2" },
    });
  });

  test("a mapping is removed from its line", async () => {
    mt940();
    const screen = await renderApp({ url: "/import" });

    await screen
      .getByRole("button", { name: "Edit the settings of MT940" })
      .click();
    const edit = dialog(screen, "Edit MT940 settings");
    await edit
      .getByRole("button", { name: "Remove Account mappings 1" })
      .click();
    await edit.getByRole("button", { name: "Save" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.importers[0]?.config).toEqual({ payee_format: "zkb" });
  });

  test("an account that does not exist is not saved", async () => {
    mt940();
    const screen = await renderApp({ url: "/import" });

    await screen
      .getByRole("button", { name: "Edit the settings of MT940" })
      .click();
    const edit = dialog(screen, "Edit MT940 settings");
    await edit
      .getByLabelText("Account mappings 1", { exact: true })
      .fill("Assets:Nowhere");
    await edit.getByRole("button", { name: "Save" }).click();

    await expect
      .element(edit.getByRole("alert"))
      .toHaveTextContent('No account "Assets:Nowhere".');
    expect(ledger.importers[0]?.config).toMatchObject({
      account_mappings: { CH93: "accounts/acc-1" },
    });
  });

  test("a switch is stored when it differs from its default", async () => {
    addImporter("beancount", "Beancount", {
      schema: {
        type: "object",
        properties: {
          import_posting_comments_as_narration: {
            type: "boolean",
            default: false,
          },
        },
      },
    });
    const screen = await renderApp({ url: "/import" });

    await screen
      .getByRole("button", { name: "Edit the settings of Beancount" })
      .click();
    const edit = dialog(screen, "Edit Beancount settings");
    await edit.getByLabelText("Import posting comments as narration").click();
    await edit.getByRole("button", { name: "Save" }).click();

    await expect.element(edit).not.toBeInTheDocument();
    expect(ledger.importers[0]?.config).toEqual({
      import_posting_comments_as_narration: true,
    });
  });
});
