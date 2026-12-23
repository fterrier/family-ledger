import { useMemo, useRef, useState } from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { AccountPicker } from "./account-picker";
import type { AttachmentInput } from "./api";
import { type Account, accountOptionsFor } from "./edit";
import type { Attachment } from "./rows";
import styles from "./attachment-dialog.module.css";

type Draft = {
  account: string;
  attachment_date: string;
  /** The file to upload, if one was chosen. */
  file: File | null;
  filename: string;
};

type Kinds = Parameters<typeof EditDialog>[0]["kinds"];

/** What an attachment says until its document is stored. */
export const STORAGE_STATUS: Record<string, string> = {
  pending_upload: "Not uploaded",
  pending_storage: "Storing…",
  failed: "Storage failed",
  timed_out: "Storage timed out",
};

/** The dialog for one attachment: editing `attachment` (and replacing its
 * file), or a new one on `date`, created and then uploaded. */
export function AttachmentDialog({
  attachment,
  accountName,
  date,
  accounts,
  recent,
  kinds,
  onSave,
  onUpload,
  onDelete,
  onClose,
}: {
  attachment: Attachment | null;
  accountName: string;
  date: string;
  accounts: readonly Account[];
  recent: readonly string[];
  kinds?: Kinds;
  /** Creates the attachment (`stored` null) or updates it. */
  onSave: (
    stored: Attachment | null,
    body: AttachmentInput,
  ) => Promise<Attachment>;
  onUpload: (stored: Attachment, file: File) => Promise<unknown>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<Draft>(() => ({
    account: accountName,
    attachment_date: attachment?.attachment_date ?? date,
    file: null,
    filename: attachment?.original_filename ?? "",
  }));
  // The attachment as last saved: an upload that fails after the create is
  // retried on it, not on a second one.
  const saved = useRef(attachment);
  const fields: Field<Draft>[] = [
    {
      key: "account",
      placement: "title",
      render: (draft, set) => (
        <Account draft={draft} set={set} accounts={accounts} recent={recent} />
      ),
    },
    {
      key: "attachment_date",
      label: "Date",
      type: "date",
      placement: "corner",
    },
    {
      key: "file",
      placement: "body",
      render: (draft, set) => (
        <FileField attachment={attachment} draft={draft} set={set} />
      ),
    },
  ];
  return (
    <EditDialog
      title={attachment ? "Edit attachment" : "New attachment"}
      saveLabel={attachment ? "Save" : "Create"}
      fields={fields}
      initial={initial}
      onSave={async (draft) => {
        const name = draft.account.trim();
        const account = accounts.find((a) => a.account_name === name);
        if (!account) throw new Error(`No account "${name}".`);
        if (!draft.filename) throw new Error("Choose a file to attach.");
        const body: AttachmentInput = {
          account: account.name,
          attachment_date: draft.attachment_date,
          original_filename: draft.filename,
          media_type: draft.file?.type || (saved.current?.media_type ?? null),
        };
        let current = saved.current;
        if (
          !current ||
          current.account !== body.account ||
          current.attachment_date !== body.attachment_date ||
          current.original_filename !== body.original_filename
        ) {
          current = await onSave(current, body);
          saved.current = current;
        }
        if (draft.file) await onUpload(current, draft.file);
      }}
      {...(attachment && {
        onDelete: { label: "Delete attachment", run: onDelete },
      })}
      {...(kinds && { kinds })}
      onClose={onClose}
    />
  );
}

function Account({
  draft,
  set,
  accounts,
  recent,
}: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  accounts: readonly Account[];
  recent: readonly string[];
}) {
  const options = useMemo(
    () => accountOptionsFor(accounts, draft.attachment_date, recent),
    [accounts, draft.attachment_date, recent],
  );
  return (
    <AccountPicker
      suggestOnFocus={false}
      aria-label="Account"
      placeholder="Account"
      options={options}
      value={draft.account}
      onValueChange={(account) => {
        set({ account });
      }}
    />
  );
}

/** The file: dropped on the box or chosen, and the stored document. */
function FileField({
  attachment,
  draft,
  set,
}: {
  attachment: Attachment | null;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
}) {
  const [over, setOver] = useState(false);
  const take = (file: File | undefined) => {
    if (file) set({ file, filename: file.name });
  };
  const status = !draft.file && attachment && STORAGE_STATUS[attachment.status];
  return (
    <div className={styles.row}>
      <label
        className={`${styles.drop ?? ""} ${over ? (styles.over ?? "") : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => {
          setOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          aria-label="File"
          className={styles.input}
          onChange={(e) => {
            take(e.target.files?.[0]);
          }}
        />
        {draft.filename ? (
          <>
            <span className={styles.name}>{draft.filename}</span>
            {status && <span className={styles.status}>{status}</span>}
            <span className={styles.hint}>
              Drop or <u>choose</u> a file to replace it
            </span>
          </>
        ) : (
          <span className={`${styles.hint ?? ""} ${styles.empty ?? ""}`}>
            Drop a file here, or <u>choose one</u>
          </span>
        )}
      </label>
      {!draft.file && attachment?.document_url && (
        <a
          href={attachment.document_url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open ${attachment.original_filename}`}
          className={styles.open}
        >
          Open ↗
        </a>
      )}
    </div>
  );
}
