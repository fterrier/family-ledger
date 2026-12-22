import {
  type ReactNode,
  type SubmitEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { errorMessage } from "../lib/api";
import styles from "./edit-dialog.module.css";

/** A field of an entity's form: a plain input by type, or its own editor. */
export type Field<V> =
  | {
      key: keyof V & string;
      label: string;
      type: "date" | "text";
      placeholder?: string;
    }
  | {
      key: string;
      /** Renders the editor for these values; `set` changes some of them. */
      render: (values: V, set: (patch: Partial<V>) => void) => ReactNode;
    };

/**
 * The edit dialog shared by every kind of entry: the entity only declares
 * its fields. It keeps the values, saves with ⌘/Ctrl+Enter or Save, shows
 * what the server refused, asks before discarding changes, and deletes
 * after a confirmation.
 */
export function EditDialog<V>({
  title,
  saveLabel = "Save",
  fields,
  initial,
  onSave,
  onDelete,
  onClose,
  aside,
}: {
  title: string;
  saveLabel?: string;
  fields: Field<V>[];
  initial: V;
  /** Saves the values; a thrown error is shown and the dialog stays open. */
  onSave: (values: V) => Promise<void>;
  onDelete?: { label: string; run: () => Promise<void> };
  onClose: () => void;
  /** Entity-specific information under the fields, such as a preview. */
  aside?: (values: V, changed: boolean) => ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<"discard" | "delete" | null>(null);
  const changed = JSON.stringify(values) !== JSON.stringify(initial);

  useEffect(() => {
    ref.current?.showModal();
    // Anywhere in the dialog, even when focus was lost to the page.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        form.current?.requestSubmit();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  const submit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (changed && !busy) void run(() => onSave(values));
  };
  const set = (patch: Partial<V>) => {
    setValues((v) => ({ ...v, ...patch }));
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      className={styles.dialog}
      onCancel={(e) => {
        // Escape: never lose changes without asking.
        e.preventDefault();
        if (changed) setAsking("discard");
        else onClose();
      }}
    >
      <form ref={form} onSubmit={submit}>
        <h2 id={`${id}-title`}>{title}</h2>
        <div className={styles.fields}>
          {fields.map((field) =>
            "render" in field ? (
              <div key={field.key} className={styles.wide}>
                {field.render(values, set)}
              </div>
            ) : (
              <label key={field.key} className={styles.field}>
                <span>{field.label}</span>
                <input
                  type={field.type}
                  value={String(values[field.key] ?? "")}
                  placeholder={field.placeholder}
                  onChange={(e) => {
                    set({ [field.key]: e.target.value } as Partial<V>);
                  }}
                />
              </label>
            ),
          )}
        </div>
        {aside?.(values, changed)}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <footer className={styles.footer}>
          {asking === "discard" ? (
            <>
              <span className={styles.question}>Discard your changes?</span>
              <button type="button" className={styles.danger} onClick={onClose}>
                Discard
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsking(null);
                }}
              >
                Keep editing
              </button>
            </>
          ) : asking === "delete" && onDelete ? (
            <>
              <span className={styles.question}>This cannot be undone.</span>
              <button
                type="button"
                className={styles.danger}
                disabled={busy}
                onClick={() => {
                  void run(onDelete.run);
                }}
              >
                {onDelete.label}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAsking(null);
                }}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              {onDelete && (
                <button
                  type="button"
                  className={`ghost ${styles.delete ?? ""}`}
                  onClick={() => {
                    setAsking("delete");
                  }}
                >
                  Delete
                </button>
              )}
              <span className={styles.hint}>⌘/Ctrl Enter to save</span>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  if (changed) setAsking("discard");
                  else onClose();
                }}
              >
                Cancel
              </button>
              <button className="primary" disabled={!changed || busy}>
                {saveLabel}
              </button>
            </>
          )}
        </footer>
      </form>
    </dialog>
  );
}
