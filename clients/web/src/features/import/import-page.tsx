import { useState } from "react";
import { List, ListRow, RowButton } from "../../components/list";
import list from "../../components/list.module.css";
import { Card, Page } from "../../components/page";
import { count } from "../../lib/format";
import { type Importer, useImporters, useRunImport } from "./api";
import { ImportDialog } from "./import-dialog";
import styles from "./import.module.css";

/** The importers the server has, the files each takes; each runs in its
 * dialog. */
export function ImportPage() {
  const importers = useImporters();
  const runImport = useRunImport();
  const [opened, setOpened] = useState<Importer | null>(null);
  const rows = importers.data ?? [];

  return (
    <Page
      title="Import"
      count={importers.data && count(importers.data.length, "importer")}
    >
      {opened && (
        <ImportDialog
          importer={opened}
          onImport={(files, options) => runImport(opened, files, options)}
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
                <RowButton
                  label={`Import with ${importer.displayName}`}
                  title="Choose the files and import"
                  onClick={() => {
                    setOpened(importer);
                  }}
                >
                  Import…
                </RowButton>
              </span>
            </ListRow>
          ))}
        </List>
      </Card>
    </Page>
  );
}
