import { useState } from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import type { Account } from "../../lib/ledger";
import type { Importer } from "./api";
import { SettingsForm } from "./settings-form";
import { formValues, toConfig, type Values } from "./settings";

/** Edits an importer's stored settings: those set are stored, an empty
 * one is left to its default (as in the Sheets client). */
export function SettingsDialog({
  importer,
  accounts,
  onSave,
  onClose,
}: {
  importer: Importer;
  accounts: readonly Account[];
  onSave: (config: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState(() =>
    formValues(importer.settings, importer.config, accounts, false),
  );
  const fields: Field<Values>[] = [
    {
      key: "settings",
      placement: "body",
      render: (values, set) =>
        importer.settings.length > 0 ? (
          <SettingsForm
            settings={importer.settings}
            values={values}
            accounts={accounts}
            unset
            onChange={set}
          />
        ) : (
          <p>No settings.</p>
        ),
    },
  ];
  return (
    <EditDialog
      entity={`${importer.displayName} settings`}
      isNew={false}
      fields={fields}
      initial={initial}
      onSave={(values) => onSave(toConfig(importer.settings, values, accounts))}
      onClose={onClose}
    />
  );
}
