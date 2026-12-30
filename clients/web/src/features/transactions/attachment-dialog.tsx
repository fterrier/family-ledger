import { useRef, useState } from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { cx } from "../../lib/cx";
import type { AttachmentInput } from "./api";
import { findAccount } from "./edit";
import { AccountField, type EntryProps } from "./entry-fields";
import type { Attachment } from "./rows";
import styles from "./attachment-dialog.module.css";

type Draft = {
  account: string;
  attachment_date: string;
  /** The file to upload, if one was chosen. */
  file: File | null;
  filename: string;
};

/** What an attachment says until its document is stored. */
export const STORAGE_STATUS: Record<string, string> = {
  pending_upload: "Not uploaded",
  pending_storage: "Storing…",
  failed: "Storage failed",
  timed_out: "Storage timed out",
};

/** The dialog for one attachment: a new one is created, then its file
 * uploaded; a stored one can get a new file. */
export function AttachmentDialog({
  entry,
  accountName,
  date,
  accounts,
  recent,
  kinds,
  onSave,
  onUpload,
  onDelete,
  onClose,
}: EntryProps<Attachment> & {
  accountName: string;
  /** Creates the attachment (`stored` null) or updates it. */
  onSave: (
    stored: Attachment | null,
    body: AttachmentInput,
  ) => Promise<Attachment>;
  onUpload: (stored: Attachment, file: File) => Promise<unknown>;
}) {
  const [initial] = useState<Draft>(() => ({
    account: accountName,
    attachment_date: entry?.attachment_date ?? date,
    file: null,
    filename: entry?.original_filename ?? "",
  }));
  // The attachment as last saved: an upload that fails after the create is
  // retried on it, not on a second one.
  const saved = useRef(entry);
  const fields: Field<Draft>[] = [
    {
      key: "account",
      placement: "title",
      render: (draft, set) => (
        <AccountField
          value={draft.account}
          date={draft.attachment_date}
          accounts={accounts}
          recent={recent}
          onChange={(account) => {
            set({ account });
          }}
        />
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
        <FileField attachment={entry} draft={draft} set={set} />
      ),
    },
  ];
  return (
    <EditDialog
      entity="attachment"
      isNew={!entry}
      fields={fields}
      initial={initial}
      onSave={async (draft) => {
        const account = findAccount(accounts, draft.account);
        if (account instanceof Error) throw account;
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
      onDelete={onDelete}
      kinds={kinds}
      onClose={onClose}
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
        className={cx(styles.drop, over && styles.over)}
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
          className="visually-hidden"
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
          <span className={cx(styles.hint, styles.empty)}>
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
