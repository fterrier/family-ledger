import {
  type ReactNode,
  type SubmitEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { errorMessage } from "../lib/api";
import { cx } from "../lib/cx";
import lines from "./dialog-lines.module.css";
import styles from "./edit-dialog.module.css";

/**
 * Where a field goes: `title` fields head the entry (the first one in
 * semibold, the next ones quieter), `corner` holds a small chip such as the
 * date, next to the dialog's title, and `body` takes the rest.
 */
type Placement = "title" | "corner" | "body";

/** The kinds of entry a new one can be, the `current` one among them. */
export type EntryKinds = readonly {
  label: string;
  current: boolean;
  open: () => void;
}[];

/** A field of an entity's form: a plain input by type, or its own editor. */
export type Field<V> =
  | {
      key: keyof V & string;
      label: string;
      type: "date" | "text";
      placement: Placement;
      placeholder?: string;
    }
  | {
      key: string;
      placement: Placement;
      /** Renders the editor for these values; `set` changes some of them,
       * and `changed` says whether any differs from the initial ones. */
      render: (
        values: V,
        set: (patch: Partial<V>) => void,
        changed: boolean,
      ) => ReactNode;
    };

/**
 * The edit dialog shared by every kind of entry: the entity only declares
 * its fields and where they go. It keeps the values, saves with ⌘/Ctrl+Enter
 * or the save button (a plain Enter never saves), shows what the server
 * refused, asks before discarding changes, and deletes after a confirmation.
 * A new entry can offer the other `kinds` it could be instead.
 */
export function EditDialog<V>({
  entity,
  isNew,
  fields,
  initial,
  onSave,
  onDelete,
  kinds,
  onClose,
}: {
  /** What the entry is, as the title says it: "transaction". */
  entity: string;
  /** A new entry is created; one that exists is saved, or deleted (when
   * it can be). */
  isNew: boolean;
  fields: Field<V>[];
  initial: V;
  /** Saves the values; a thrown error is shown and the dialog stays open. */
  onSave: (values: V) => Promise<void>;
  /** Deletes the entry; none for an entity that is never deleted. */
  onDelete?: (() => Promise<void>) | undefined;
  /** For a new entry: the kinds it can be instead. */
  kinds?: EntryKinds | undefined;
  onClose: () => void;
}) {
  const title = `${isNew ? "New" : "Edit"} ${entity}`;
  const saveLabel = isNew ? "Create" : "Save";
  const ref = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const [values, setValues] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Discarding goes on to close the dialog or to open another kind.
  const [asking, setAsking] = useState<
    { discard: () => void } | "delete" | null
  >(null);
  const changed = JSON.stringify(values) !== JSON.stringify(initial);

  useEffect(() => {
    ref.current?.showModal();
    // Start in the entry's leading field, not the first in the page order.
    form.current
      ?.querySelector<HTMLInputElement>(`.${styles.title ?? ""} input`)
      ?.focus();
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
  /** Leaves the entry, asking first if it was changed. */
  const leave = (then: () => void) => {
    if (changed) setAsking({ discard: then });
    else then();
  };
  const close = () => {
    leave(onClose);
  };

  const render = (field: Field<V>) => {
    if ("render" in field) {
      return <div key={field.key}>{field.render(values, set, changed)}</div>;
    }
    return (
      <input
        key={field.key}
        aria-label={field.label}
        type={field.type}
        value={String(values[field.key] ?? "")}
        placeholder={field.placeholder ?? field.label}
        onChange={(e) => {
          set({ [field.key]: e.target.value } as Partial<V>);
        }}
      />
    );
  };
  const at = (placement: Placement) =>
    fields.filter((f) => f.placement === placement).map(render);

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      className={styles.dialog}
      onCancel={(e) => {
        // Escape: never lose changes without asking.
        e.preventDefault();
        close();
      }}
    >
      <form
        ref={form}
        onSubmit={submit}
        onKeyDown={(e) => {
          // Only ⌘/Ctrl+Enter saves: a stray Enter never writes.
          const target = e.target as HTMLElement;
          if (e.key === "Enter" && target.tagName === "INPUT") {
            e.preventDefault();
          }
        }}
      >
        <div className={styles.top}>
          {isNew && kinds ? (
            <div className={styles.heading}>
              <h2 id={`${id}-title`} className="visually-hidden">
                {title}
              </h2>
              <span aria-hidden="true">New</span>
              <div
                role="group"
                aria-label="Kind of entry"
                className="segmented"
              >
                {kinds.map((kind) => (
                  <button
                    key={kind.label}
                    type="button"
                    aria-pressed={kind.current}
                    onClick={() => {
                      if (!kind.current) leave(kind.open);
                    }}
                  >
                    {kind.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <h2 id={`${id}-title`}>{title}</h2>
          )}
          <div className={styles.corner}>{at("corner")}</div>
        </div>
        <div className={styles.title}>{at("title")}</div>
        <div className={styles.body}>{at("body")}</div>
        {error && (
          <p role="alert" className={lines.problem}>
            {error}
          </p>
        )}
        <footer className={styles.footer}>
          {asking && asking !== "delete" ? (
            <>
              <span className={styles.question}>Discard your changes?</span>
              <button type="button" className="danger" onClick={asking.discard}>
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
          ) : asking === "delete" ? (
            <>
              <span className={styles.question}>This cannot be undone.</span>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => {
                  if (onDelete) void run(onDelete);
                }}
              >
                Delete {entity}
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
              {!isNew && onDelete && (
                <button
                  type="button"
                  className={cx("ghost", styles.delete)}
                  onClick={() => {
                    setAsking("delete");
                  }}
                >
                  Delete
                </button>
              )}
              <span className={styles.hint}>
                ⌘ Enter to {saveLabel.toLowerCase()}
              </span>
              <button type="button" className="ghost" onClick={close}>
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
