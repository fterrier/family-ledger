import { useState } from "react";
import { List, ListRow } from "../../components/list";
import list from "../../components/list.module.css";
import { Card, Page } from "../../components/page";
import { count } from "../../lib/format";
import { useAccounts } from "../../lib/ledger";
import {
  type Importer,
  useImporters,
  useRunImport,
  useSaveSettings,
} from "./api";
import { ImportDialog } from "./import-dialog";
import { SettingsDialog } from "./settings-dialog";
import styles from "./import.module.css";

/** The importers the server has, the files each takes; each runs, or has
 * its settings edited, in a dialog. */
export function ImportPage() {
  const importers = useImporters();
  const accounts = useAccounts().data;
  const runImport = useRunImport();
  const saveSettings = useSaveSettings();
  const [opened, setOpened] = useState<{
    importer: Importer;
    edit: boolean;
  } | null>(null);
  const rows = importers.data ?? [];

  return (
    <Page
      title="Import"
      count={importers.data && count(importers.data.length, "importer")}
    >
      {/* Accounts are shown by name: the dialogs wait for them. */}
      {opened && accounts && !opened.edit && (
        <ImportDialog
          importer={opened.importer}
          accounts={accounts}
          onImport={(files, config) =>
            runImport(opened.importer, files, config)
          }
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
      {opened && accounts && opened.edit && (
        <SettingsDialog
          importer={opened.importer}
          accounts={accounts}
          onSave={(config) => saveSettings(opened.importer, config)}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
      {importers.isError && (
        <div className="banner">
          <span role="alert">Could not load the importers.</span>
        </div>
      )}
      <Card>
        <List
          label="Importers"
          columns={styles.columns}
          headers={["Importer", "Files"]}
          status={
            importers.isPending
              ? "Loading importers…"
              : rows.length === 0
                ? "No importers installed."
                : null
          }
        >
          {rows.map((importer) => (
            <ListRow key={importer.name} columns={styles.columns}>
              <span role="gridcell">{importer.displayName}</span>
              <span role="gridcell">
                {importer.files.length > 0 ? (
                  importer.files.map((f) => f.label).join(", ")
                ) : (
                  <span className={styles.none}>No file</span>
                )}
              </span>
              <span role="gridcell" className={list.actions}>
                <button
                  type="button"
                  className="ghost"
                  aria-label={`Edit the settings of ${importer.displayName}`}
                  title="Edit the stored settings"
                  onClick={() => {
                    setOpened({ importer, edit: true });
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="primary"
                  aria-label={`Import with ${importer.displayName}`}
                  title="Choose the files and import"
                  onClick={() => {
                    setOpened({ importer, edit: false });
                  }}
                >
                  Import
                </button>
              </span>
            </ListRow>
          ))}
        </List>
      </Card>
    </Page>
  );
}
