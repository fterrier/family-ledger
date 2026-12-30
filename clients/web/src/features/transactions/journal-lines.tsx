import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react";
import { RowButton } from "../../components/list";
import list from "../../components/list.module.css";
import { cx } from "../../lib/cx";
import { formatAmount, money } from "../../lib/format";
import type { DoctorIssue } from "../../lib/ledger";
import { Picker, type PickerOptions } from "../../components/picker";
import { AccountOptionsContext } from "./entry-fields";
import { STORAGE_STATUS } from "./attachment-dialog";
import { balanceOff } from "./balance-dialog";
import { type Field } from "./edit";
import {
  type Attachment,
  type BalanceAssertion,
  type Posting,
  type TxRow,
} from "./rows";
import styles from "./transactions.module.css";

/** The field being edited, on the line with this key. */
export type Editing = { key: string; field: Field } | null;

/** A journal line, placed by the virtual list. */
function GridRow({
  top,
  className,
  selected,
  children,
}: {
  top: number;
  className: string;
  selected?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="row"
      aria-selected={selected}
      className={className}
      style={{ transform: `translateY(${String(top)}px)` }}
    >
      {children}
    </div>
  );
}

/** An amount and its currency, as journal lines show them. */
function Money({ amount, symbol }: { amount: string; symbol: string }) {
  return (
    <>
      <span>{formatAmount(amount)}</span>{" "}
      <span className={styles.symbol}>{symbol}</span>
    </>
  );
}

/** An account path with the leaf emphasized: "Expenses:Food:" + "Groceries". */
function AccountName({ name }: { name: string | null }) {
  if (!name) return null;
  const cut = name.lastIndexOf(":") + 1;
  return (
    <span title={name}>
      <span className={styles.path}>{name.slice(0, cut)}</span>
      {name.slice(cut)}
    </span>
  );
}

function CellInput({
  label,
  initial,
  picker,
  onDone,
}: {
  label: string;
  initial: string;
  /** Pick from these accounts, for an account cell. */
  picker?: PickerOptions | undefined;
  /** Called once with the value, or null when cancelled. */
  onDone: (value: string | null) => void;
}) {
  const save = useRef(false);
  const props = {
    "aria-label": label,
    defaultValue: initial,
    autoFocus: true,
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      const end = e.currentTarget.value.length;
      e.currentTarget.setSelectionRange(end, end);
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" || e.key === "Tab" || e.key === "Escape") {
        e.preventDefault();
        save.current = e.key !== "Escape";
        e.currentTarget.blur();
      }
    },
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      // Only Enter and Tab save: a stray keypress followed by a click
      // elsewhere must never write to the ledger.
      onDone(save.current ? e.currentTarget.value.trim() : null);
    },
  };
  if (!picker) return <input {...props} />;
  return (
    <Picker
      {...props}
      options={picker}
      onPick={(input) => {
        save.current = true;
        input.blur();
      }}
    />
  );
}

type EditProps = {
  editing: Editing;
  onEdit: (field: Field) => void;
  onDone: (field: Field, value: string | null) => void;
};

/** A clickable value that turns into an input while being edited. */
function Editable({
  field,
  editing,
  initial,
  onEdit,
  onDone,
  className,
  children,
}: EditProps & {
  field: Field;
  initial: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  const accountOptions = useContext(AccountOptionsContext);
  if (editing?.field === field) {
    return (
      <CellInput
        label={`Edit ${field}`}
        initial={initial}
        picker={field === "account" ? accountOptions : undefined}
        onDone={(value) => {
          onDone(field, value);
        }}
      />
    );
  }
  return (
    <span
      className={cx(styles.editable, className)}
      onClick={() => {
        onEdit(field);
      }}
    >
      {children}
    </span>
  );
}

function Annotation({ posting }: { posting: Posting }) {
  return (
    <>
      {posting.cost && `{${money(posting.cost)}}`}
      {posting.cost && posting.price && " "}
      {posting.price && `@ ${money(posting.price)}`}
    </>
  );
}

/** Asks how much to split off a posting, laid out on the grid's columns. */
function SplitLine({
  posting,
  onSplit,
  onCancel,
}: {
  posting: Posting;
  onSplit: (value: string) => void;
  onCancel: () => void;
}) {
  return (
    <form
      className={styles.contents}
      onSubmit={(e) => {
        e.preventDefault();
        const amount = new FormData(e.currentTarget).get("amount");
        onSplit(typeof amount === "string" ? amount.trim() : "");
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <span role="gridcell" className={cx(styles.account, styles.splitLabel)}>
        ↳ Split off part of {money(posting.units)}
      </span>
      <span role="gridcell" className={styles.amount}>
        <input
          name="amount"
          aria-label="Amount to split off"
          className={styles.splitInput}
          placeholder="Amount"
          autoFocus
          required
        />
      </span>
      <span role="gridcell" className={styles.splitButtons}>
        <button className="primary">Split</button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
      </span>
      <span role="gridcell" />
    </form>
  );
}

/** A narration, or a button to add one, as an editable field. */
function Narration({
  value,
  ...edit
}: EditProps & { value: string | null | undefined }) {
  if (edit.editing?.field === "narration" || value) {
    return (
      <Editable
        field="narration"
        initial={value ?? ""}
        className={styles.narration}
        {...edit}
      >
        {value}
      </Editable>
    );
  }
  return (
    <button
      type="button"
      className={cx("ghost", list.reveal)}
      onClick={() => {
        edit.onEdit("narration");
      }}
    >
      Add narration
    </button>
  );
}

/** Checked when every loaded transaction is selected, partly when some are. */
export function SelectAll({
  selected,
  total,
  onChange,
}: {
  selected: number;
  total: number;
  onChange: (all: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const some = selected > 0 && selected < total;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className={styles.checkbox}
      aria-label="Select all"
      checked={total > 0 && selected >= total}
      onChange={() => {
        onChange(selected < total);
      }}
    />
  );
}

function Issues({ issues }: { issues: DoctorIssue[] }) {
  return (
    <span
      className={styles.issue}
      title={issues.map((i) => i.message).join("\n")}
    >
      {issues.map((i) => i.message).join(" · ")}
    </span>
  );
}

/** A balance or attachment line: its date, tag and account (`children`
 * add to them), its own amount and annotation cells, and Edit. */
function EntryLine({
  tag,
  date,
  accountName,
  amount,
  annotation,
  editLabel,
  failed,
  top,
  onOpen,
  children,
}: EntryLineProps & {
  tag: string;
  date: string;
  amount: ReactNode;
  annotation: ReactNode;
  editLabel: string;
  failed: boolean;
  children?: ReactNode;
}) {
  return (
    <GridRow
      top={top}
      className={cx(styles.row, styles.entry, failed && styles.failed)}
    >
      <span role="gridcell" />
      <span role="gridcell" className={list.date}>
        {date}
      </span>
      <span role="gridcell" className={styles.description}>
        <span className={styles.entryTag}>{tag}</span>
        <AccountName name={accountName} />
        {children}
      </span>
      <span role="gridcell" className={styles.amount}>
        {amount}
      </span>
      <span role="gridcell" className={styles.annotation}>
        {annotation}
      </span>
      <span role="gridcell" className={list.actions}>
        <RowButton label={editLabel} title="Edit" onClick={onOpen}>
          Edit
        </RowButton>
      </span>
    </GridRow>
  );
}

type EntryLineProps = {
  accountName: string;
  top: number;
  onOpen: () => void;
};

/** A balance assertion: changed only in its dialog, as anything that
 * changes amounts. */
export function BalanceLine({
  assertion,
  issue,
  ...line
}: EntryLineProps & {
  assertion: BalanceAssertion;
  issue: DoctorIssue | undefined;
}) {
  return (
    <EntryLine
      tag="Balance"
      date={assertion.assertion_date}
      amount={<Money {...assertion.amount} />}
      annotation={balanceOff(issue?.details, assertion.amount.symbol)}
      editLabel={`Edit balance of ${line.accountName}`}
      failed={Boolean(issue)}
      {...line}
    />
  );
}

/** An attachment: its file and account, and a link to the stored document. */
export function AttachmentLine({
  attachment,
  failed,
  ...line
}: EntryLineProps & { attachment: Attachment; failed: boolean }) {
  const status = STORAGE_STATUS[attachment.status];
  const file = attachment.original_filename;
  return (
    <EntryLine
      tag="Attachment"
      date={attachment.attachment_date}
      amount={status && <span className={styles.storage}>{status}</span>}
      annotation={
        attachment.document_url && (
          <a
            href={attachment.document_url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${file}`}
          >
            Open ↗
          </a>
        )
      }
      editLabel={`Edit attachment ${file}`}
      failed={failed}
      {...line}
    >
      <span className={styles.file} title={file}>
        {file}
      </span>
    </EntryLine>
  );
}

export function JournalLine({
  row,
  top,
  issues,
  editing,
  onEdit,
  onDone,
  onSplit,
  onUnsplit,
  onOpen,
  onInsert,
  onSplitOff,
  onCancelSplit,
  selected,
  onSelect,
}: {
  row: TxRow;
  top: number;
  selected: boolean;
  /** Toggles the transaction, or with `range` selects up to it. */
  onSelect: (range: boolean) => void;
  issues: DoctorIssue[] | undefined;
  editing: Editing;
  onEdit: (field: Field) => void;
  onDone: (field: Field, value: string | null) => void;
  /** Opens the line asking how much to split off this posting. */
  onSplit: () => void;
  /** Opens the edit dialog of the line's transaction. */
  onOpen: () => void;
  /** Opens a new transaction dated like this line. */
  onInsert: () => void;
  onUnsplit: () => void;
  /** On a split line: split off this (typed) amount. */
  onSplitOff: (value: string) => void;
  onCancelSplit: () => void;
}) {
  const { transaction } = row;
  const edit = { editing, onEdit, onDone };
  const className = cx(
    styles.row,
    row.kind === "transaction" ? styles.header : styles.line,
    row.band && styles.band,
    row.kind === "transaction" && issues && styles.withIssues,
    selected && styles.selected,
  );

  if (row.kind === "transaction") {
    return (
      <GridRow top={top} className={className} selected={selected}>
        <span role="gridcell" className={styles.check}>
          {/* Hovering the boundary above the line offers a new one there. */}
          <button
            type="button"
            className={styles.insert}
            aria-label={`New transaction on ${transaction.transaction_date}`}
            onClick={onInsert}
          >
            <span>+ New</span>
          </button>
          <input
            type="checkbox"
            className={styles.checkbox}
            aria-label={`Select ${transaction.payee ?? transaction.transaction_date}`}
            checked={selected}
            onChange={(e) => {
              const { nativeEvent } = e;
              onSelect(
                nativeEvent instanceof MouseEvent && nativeEvent.shiftKey,
              );
            }}
          />
        </span>
        <span role="gridcell" className={list.date}>
          {transaction.transaction_date}
        </span>
        <span role="gridcell" className={styles.description}>
          <Editable
            field="payee"
            initial={transaction.payee ?? ""}
            className={styles.payee}
            {...edit}
          >
            {transaction.payee || "—"}
          </Editable>
          <Narration value={transaction.narration} {...edit} />
          {issues && <Issues issues={issues} />}
        </span>
        <span role="gridcell" />
        <span role="gridcell" />
        <span role="gridcell" className={list.actions}>
          <RowButton title="Edit dates, amounts and postings" onClick={onOpen}>
            Edit
          </RowButton>
        </span>
      </GridRow>
    );
  }

  if (row.kind === "split") {
    return (
      <GridRow top={top} className={className}>
        <span role="gridcell" />
        <span role="gridcell" />
        <SplitLine
          posting={row.posting}
          onSplit={onSplitOff}
          onCancel={onCancelSplit}
        />
      </GridRow>
    );
  }

  const { posting } = row;
  return (
    <GridRow top={top} className={className}>
      <span role="gridcell" />
      <span role="gridcell" />
      <span role="gridcell" className={cx(styles.account, styles.description)}>
        <Editable
          field="account"
          initial={posting.account_name ?? ""}
          {...edit}
        >
          {posting.account_name ? (
            <AccountName name={posting.account_name} />
          ) : (
            <span className={styles.unassigned}>Unassigned</span>
          )}
        </Editable>
        {posting.account && <Narration value={posting.narration} {...edit} />}
      </span>
      <span role="gridcell" className={styles.amount}>
        <Money {...posting.units} />
      </span>
      <span role="gridcell" className={styles.annotation}>
        <Annotation posting={posting} />
      </span>
      <span role="gridcell" className={list.actions}>
        {transaction.postings.length > 2 && (
          <RowButton
            title="Merge this posting back into a matching one"
            onClick={onUnsplit}
          >
            Unsplit
          </RowButton>
        )}
        <RowButton
          title="Split off part of this posting into a new one"
          onClick={onSplit}
        >
          Split
        </RowButton>
      </span>
    </GridRow>
  );
}
