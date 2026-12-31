import { type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { InputLine, LabelLine } from "../../components/dialog-lines";
import lines from "../../components/dialog-lines.module.css";
import dialogs from "../../components/edit-dialog.module.css";
import { errorMessage } from "../../lib/api";
import { cx } from "../../lib/cx";
import { count } from "../../lib/format";
import { humanize, type Importer, type ImportResult } from "./api";
import styles from "./import.module.css";

/** Runs one import: the files the importer takes and the options it needs,
 * then what it did (per kind of entry, and its warnings). */
export function ImportDialog({
  importer,
  onImport,
  onClose,
}: {
  importer: Importer;
  onImport: (
    files: Record<string, File>,
    options: Record<string, string>,
  ) => Promise<ImportResult>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const id = useId();
  const [files, setFiles] = useState<Record<string, File>>({});
  const [options, setOptions] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const ready =
    importer.files.every((f) => !f.required || files[f.name]) &&
    importer.options.every((o) => options[o.key]?.trim());

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const submit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await onImport(files, options));
    } catch (failure) {
      setError(errorMessage(failure));
    }
    setBusy(false);
  };

  const title = `Import with ${importer.displayName}`;
  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      className={dialogs.dialog}
      onCancel={(e) => {
        // While importing, Escape does not hide the run.
        if (busy) e.preventDefault();
        else onClose();
      }}
    >
      <form onSubmit={(e) => void submit(e)}>
        <div className={dialogs.top}>
          <h2 id={`${id}-title`}>{title}</h2>
        </div>
        <div className={dialogs.body}>
          {result ? (
            <Result result={result} />
          ) : (
            <>
              {importer.files.map((file, i) => (
                <LabelLine
                  key={file.name}
                  label={
                    file.required ? file.label : `${file.label} (optional)`
                  }
                  last={
                    i === importer.files.length - 1 && !importer.options.length
                  }
                >
                  <FileInput
                    label={file.label}
                    accept={file.accept}
                    file={files[file.name]}
                    onFile={(chosen) => {
                      setFiles(({ [file.name]: _, ...rest }) =>
                        chosen ? { ...rest, [file.name]: chosen } : rest,
                      );
                    }}
                  />
                </LabelLine>
              ))}
              {importer.options.map((option, i) => (
                <InputLine
                  key={option.key}
                  label={option.label}
                  type={option.type}
                  value={options[option.key] ?? ""}
                  last={i === importer.options.length - 1}
                  onChange={(value) => {
                    setOptions((o) => ({ ...o, [option.key]: value }));
                  }}
                />
              ))}
              {importer.files.length + importer.options.length === 0 && (
                <p className={styles.empty}>Uses its stored settings only.</p>
              )}
            </>
          )}
        </div>
        {error && (
          <p role="alert" className={lines.problem}>
            {error}
          </p>
        )}
        <footer className={dialogs.footer}>
          {result ? (
            <>
              <span role="status" className={dialogs.hint}>
                Imported.
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigate("/?last_import=1");
                }}
              >
                Show in the ledger
              </button>
              <button type="button" className="primary" onClick={onClose}>
                Done
              </button>
            </>
          ) : (
            <>
              <span className={dialogs.hint}>{busy ? "Importing…" : null}</span>
              <button type="button" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button
                type="submit"
                className="primary"
                disabled={!ready || busy}
              >
                Import
              </button>
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}

/** A file to send: a button showing the chosen file's name. */
function FileInput({
  label,
  accept,
  file,
  onFile,
}: {
  label: string;
  accept: readonly string[];
  file: File | undefined;
  onFile: (file: File | null) => void;
}) {
  return (
    <label className={styles.file}>
      <input
        type="file"
        className="visually-hidden"
        aria-label={label}
        accept={accept.join(",")}
        onChange={(e) => {
          onFile(e.target.files?.[0] ?? null);
        }}
      />
      <span className={file ? styles.chosen : styles.choose}>
        {file ? file.name : "Choose a file…"}
      </span>
    </label>
  );
}

/** What the import did: per kind of entry, what it created, skipped as
 * already there, and could not import (with examples); then its warnings. */
function Result({ result }: { result: ImportResult }) {
  const entities = Object.entries(result.entities ?? {});
  const warnings = result.warnings ?? [];
  return (
    <>
      {entities.length === 0 && (
        <p className={styles.empty}>Nothing to import.</p>
      )}
      {entities.map(([kind, counts], i) => (
        <div key={kind}>
          <LabelLine
            label={humanize(kind)}
            last={i === entities.length - 1 && warnings.length === 0}
          >
            <span className={cx(lines.text, styles.wide)}>
              {`${String(counts.created)} created · ${count(counts.duplicate, "duplicate")} · ${count(counts.errors?.count ?? 0, "error")}`}
            </span>
          </LabelLine>
          {counts.errors?.examples?.map((example) => (
            <p key={example} className={lines.problem}>
              {example}
            </p>
          ))}
        </div>
      ))}
      {warnings.length > 0 && (
        <ul aria-label="Warnings" className={styles.warnings}>
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
    </>
  );
}
