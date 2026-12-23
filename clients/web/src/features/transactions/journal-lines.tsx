import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react";
import { type DoctorIssue } from "./api";
import { type Field, type Move } from "./cursor";
import { formatAmount, balanceOff, money } from "./format";
import { STORAGE_STATUS } from "./attachment-dialog";
import {
  type Attachment,
  type BalanceAssertion,
  type Posting,
  type TxRow,
} from "./rows";
import {
  type AccountOptions,
  AccountOptionsContext,
  AccountPicker,
} from "./account-picker";
import styles from "./transactions.module.css";
import { cx } from "../../lib/cx";

/** The cell being edited; `seed` replaces its value when editing started by
 * typing on it. */
export type Editing = { key: string; field: Field; seed?: string } | null;
/** How an edit ended, which decides where the keyboard cursor goes. */
export type Exit = "enter" | "tab" | "shift-tab" | "escape" | "blur";
export const EXIT_MOVES: Partial<Record<Exit, Move>> = {
  enter: "down",
  tab: "next",
  "shift-tab": "prev",
};
export const cellId = (key: string, field: Field) => `cell:${key}:${field}`;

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

/** What a cell needs from its line: where the keyboard cursor stands, and
 * what clicking a cell does. */
type CellLine = {
  rowKey: string;
  active: Field | null;
  onFocus: (field: Field) => void;
};

/** A cell the keyboard cursor can stand on. */
function Cell({
  field,
  line,
  className,
  children,
}: {
  field: Field;
  line: CellLine;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <span
      id={cellId(line.rowKey, field)}
      aria-current={line.active === field || undefined}
      className={cx(className, line.active === field && styles.active)}
      onClick={() => {
        line.onFocus(field);
      }}
    >
      {children}
    </span>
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
  picker?: AccountOptions | undefined;
  /** Called once with the value (null when cancelled) and how it ended. */
  onDone: (value: string | null, exit: Exit) => void;
}) {
  const exit = useRef<Exit>("blur");
  const props = {
    "aria-label": label,
    defaultValue: initial,
    autoFocus: true,
    onFocus: (e: FocusEvent<HTMLInputElement>) => {
      const end = e.currentTarget.value.length;
      e.currentTarget.setSelectionRange(end, end);
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      const key = e.key === "Tab" ? (e.shiftKey ? "shift-tab" : "tab") : e.key;
      if (key === "Enter" || key === "Escape" || key.endsWith("tab")) {
        e.preventDefault();
        exit.current = key.toLowerCase() as Exit;
        e.currentTarget.blur();
      }
    },
    onBlur: (e: FocusEvent<HTMLInputElement>) => {
      // Only Enter and Tab save: a stray keypress followed by a click
      // elsewhere must never write to the ledger.
      const save = exit.current === "enter" || exit.current.endsWith("tab");
      onDone(save ? e.currentTarget.value.trim() : null, exit.current);
    },
  };
  if (!picker) return <input {...props} />;
  return (
    <AccountPicker
      {...props}
      options={picker}
      onPick={(input) => {
        exit.current = "enter";
        input.blur();
      }}
    />
  );
}

type EditProps = {
  rowKey: string;
  editing: Editing;
  active: Field | null;
  onEdit: (field: Field) => void;
  onDone: (field: Field, value: string | null, exit: Exit) => void;
};

/** A clickable value that turns into an input while being edited. */
function Editable({
  field,
  rowKey,
  editing,
  active,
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
        initial={editing.seed ?? initial}
        picker={field === "account" ? accountOptions : undefined}
        onDone={(value, exit) => {
          onDone(field, value, exit);
        }}
      />
    );
  }
  return (
    <Cell
      field={field}
      line={{ rowKey, active, onFocus: onEdit }}
      className={cx(styles.editable, className)}
    >
      {children}
    </Cell>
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
      id={cellId(edit.rowKey, "narration")}
      aria-current={edit.active === "narration" || undefined}
      tabIndex={-1}
      className={cx(
        "ghost",
        styles.reveal,
        edit.active === "narration" && styles.active,
      )}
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
      tabIndex={-1}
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
  ...line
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
      <span role="gridcell" className={styles.date}>
        {date}
      </span>
      <span role="gridcell" className={styles.description}>
        <span className={styles.entryTag}>{tag}</span>
        <Cell field="account" line={line}>
          <AccountName name={accountName} />
        </Cell>
        {children}
      </span>
      <span role="gridcell" className={styles.amount}>
        {amount}
      </span>
      <span role="gridcell" className={styles.annotation}>
        {annotation}
      </span>
      <span role="gridcell" className={styles.actions}>
        <button
          type="button"
          className={cx("ghost", styles.reveal)}
          aria-label={editLabel}
          title="Edit (e)"
          onClick={onOpen}
        >
          Edit
        </button>
      </span>
    </GridRow>
  );
}

type EntryLineProps = CellLine & {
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
      amount={
        <Cell field="amount" line={line}>
          <Money {...assertion.amount} />
        </Cell>
      }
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
  active,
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
  active: Field | null;
  onEdit: (field: Field) => void;
  onDone: (field: Field, value: string | null, exit: Exit) => void;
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
  const edit = { rowKey: row.key, editing, active, onEdit, onDone };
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
            tabIndex={-1}
            aria-label={`New transaction on ${transaction.transaction_date}`}
            onClick={onInsert}
          >
            <span>+ New</span>
          </button>
          <input
            type="checkbox"
            className={styles.checkbox}
            tabIndex={-1}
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
        <span role="gridcell" className={styles.date}>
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
        <span role="gridcell" className={styles.actions}>
          <button
            type="button"
            className={cx("ghost", styles.reveal)}
            title="Edit dates, amounts and postings (e)"
            onClick={onOpen}
          >
            Edit
          </button>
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
      <span role="gridcell" className={styles.actions}>
        {transaction.postings.length > 2 && (
          <button
            type="button"
            className={cx("ghost", styles.reveal)}
            title="Merge this posting back into a matching one"
            onClick={onUnsplit}
          >
            Unsplit
          </button>
        )}
        <button
          type="button"
          className={cx("ghost", styles.reveal)}
          title="Split off part of this posting into a new one (s)"
          onClick={onSplit}
        >
          Split
        </button>
      </span>
    </GridRow>
  );
}
