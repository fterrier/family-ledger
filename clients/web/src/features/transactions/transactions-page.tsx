import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router";
import { errorMessage } from "../../lib/api";
import { getDefaultCurrency } from "../../lib/preferences";
import {
  FILTER_KEYS,
  type Filters,
  KINDS,
  shownKinds,
  type DoctorIssue,
  useAccounts,
  useAttachments,
  useBalanceAssertions,
  useDeleteTransaction,
  useDoctorIssues,
  useEntryWrites,
  useMergeTransactions,
  useSaveTransaction,
  useWriteTransaction,
  useSplitPosting,
  useTransactionsByName,
  useTransactionPages,
} from "./api";
import {
  type Cursor,
  type Field,
  fieldAt,
  findNext,
  type Move,
  moveCursor,
} from "./cursor";
import { formatAmount, balanceOff, money } from "./format";
import { AttachmentDialog, STORAGE_STATUS } from "./attachment-dialog";
import { BalanceDialog } from "./balance-dialog";
import { TransactionDialog } from "./transaction-dialog";
import { type Account, accountOptionsFor, applyEdit, type Edit } from "./edit";
import { matchesFilters } from "./filter";
import {
  type Attachment,
  type BalanceAssertion,
  journalRows,
  type Posting,
  type Row,
  type Transaction,
} from "./rows";

import {
  type AccountOptions,
  AccountOptionsContext,
  AccountPicker,
} from "./account-picker";
import {
  AssignAccount,
  BulkBar,
  DeleteDialog,
  describe,
  MergeDialog,
} from "./bulk-bar";
import {
  EMPTY,
  extendTo,
  type Selection,
  selectAll,
  toggle,
} from "./selection";
import { ShortcutsDialog } from "./shortcuts";
import styles from "./transactions.module.css";

/** Rows that belong to a transaction (everything but balance assertions). */
type TxRow = Exclude<Row, { kind: "balance" | "attachment" }>;
/** The entry dialog: the entry as it was when opened (null for a new one)
 * and the date a new one starts on. */
type Opened =
  | { kind: "transaction"; entry: Transaction | null; date: string }
  | { kind: "balance"; entry: BalanceAssertion | null; date: string }
  | { kind: "attachment"; entry: Attachment | null; date: string };

/** What a new entry can be, as the dialog offers to switch. */
const ENTRY_KINDS = [
  ["transaction", "Transaction"],
  ["balance", "Balance"],
  ["attachment", "Attachment"],
] as const;

const isTxRow = (row: Row | null | undefined): row is TxRow =>
  row != null && "transaction" in row;

const HEADER_HEIGHT = 36;
const LINE_HEIGHT = 30;

/** The cell being edited; `seed` replaces its value when editing started by
 * typing on it. */
type Editing = { key: string; field: Field; seed?: string } | null;
/** How an edit ended, which decides where the keyboard cursor goes. */
type Exit = "enter" | "tab" | "shift-tab" | "escape" | "blur";
const EXIT_MOVES: Partial<Record<Exit, Move>> = {
  enter: "down",
  tab: "next",
  "shift-tab": "prev",
};
const cellId = (key: string, field: Field) => `cell:${key}:${field}`;

type SetFilters = (patch: Filters) => void;

function useFilters(): [Filters, SetFilters] {
  const [params, setParams] = useSearchParams();
  const filters = Object.fromEntries(
    FILTER_KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)]] : [])),
  ) as Filters;
  const setFilters: SetFilters = (patch) => {
    setParams(
      (prev) => {
        for (const [key, value] of Object.entries(patch)) {
          if (value) prev.set(key, value);
          else prev.delete(key);
        }
        return prev;
      },
      { replace: true },
    );
  };
  return [filters, setFilters];
}

const UNASSIGNED = "Unassigned";
const thisYear = new Date().getFullYear();
const YEARS = [thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map(String);

function FilterBar({
  filters,
  setFilters,
  issueCount,
}: {
  filters: Filters;
  setFilters: SetFilters;
  /** How many entries the doctor flagged, once it has run. */
  issueCount: number | undefined;
}) {
  const accountOptions = useContext(AccountOptionsContext);
  // "Unassigned" is the account of postings that have none: listed first.
  const filterOptions = useMemo(
    () => ({
      ...accountOptions,
      open: [UNASSIGNED, ...accountOptions.open],
      recent: [UNASSIGNED, ...accountOptions.recent],
    }),
    [accountOptions],
  );
  const field = (
    key: keyof Filters,
    label: string,
    props: {
      type?: string;
      className?: string | undefined;
      placeholder?: string;
    } = {},
  ) => (
    <label className={styles.field}>
      {label}
      <input
        {...props}
        value={filters[key] ?? ""}
        onChange={(e) => {
          setFilters({ [key]: e.target.value.trim() });
        }}
      />
    </label>
  );
  return (
    <div role="search" aria-label="Filters" className={styles.toolbar}>
      <div className="segmented">
        {YEARS.map((year) => {
          const active =
            filters.from_date === `${year}-01-01` &&
            filters.to_date === `${year}-12-31`;
          return (
            <button
              key={year}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setFilters(
                  active
                    ? { from_date: "", to_date: "" }
                    : { from_date: `${year}-01-01`, to_date: `${year}-12-31` },
                );
              }}
            >
              {year}
            </button>
          );
        })}
      </div>
      {field("from_date", "From", { type: "date" })}
      {field("to_date", "To", { type: "date" })}
      <label className={styles.field}>
        Account
        <AccountPicker
          // Named explicitly: the label also holds the option list.
          aria-label="Account"
          options={filterOptions}
          className={styles.search}
          placeholder="e.g. Expenses:Food"
          value={filters.unassigned ? UNASSIGNED : (filters.account_name ?? "")}
          onValueChange={(value) => {
            const name = value.trim();
            setFilters(
              name === UNASSIGNED
                ? { unassigned: "1", account_name: "" }
                : { account_name: name, unassigned: "" },
            );
          }}
        />
      </label>
      {field("currency", "Currency", {
        className: styles.currency,
        placeholder: "Any",
      })}
      <div className={styles.field}>
        Show
        <div role="group" aria-label="Show" className="segmented">
          {KINDS.map(([kind, label]) => {
            const shown = shownKinds(filters.show);
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={shown.has(kind)}
                onClick={() => {
                  const next = KINDS.map(([k]) => k).filter(
                    (k) => shown.has(k) !== (k === kind),
                  );
                  // At least one kind stays shown.
                  if (next.length === 0) return;
                  setFilters({
                    show: next.length === KINDS.length ? "" : next.join(","),
                  });
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
      {(filters.issues || Boolean(issueCount)) && (
        <button
          type="button"
          className={styles.issuesToggle}
          aria-pressed={Boolean(filters.issues)}
          title="Show only what the doctor flagged"
          onClick={() => {
            setFilters({ issues: filters.issues ? "" : "1" });
          }}
        >
          {issueCount ?? 0} {issueCount === 1 ? "issue" : "issues"}
        </button>
      )}
      {Object.keys(filters).length > 0 && (
        <button
          type="button"
          className="ghost"
          onClick={() => {
            setFilters(Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])));
          }}
        >
          Clear
        </button>
      )}
    </div>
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

const NO_ACCOUNTS: Account[] = [];
const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;

/** Turns a committed value into an edit, or an error message. Only light
 * sanity checks here; the server validates everything else. */
function toEdit(
  row: TxRow,
  field: Field,
  value: string,
  accounts: Account[],
): Edit | string | null {
  const { transaction } = row;
  if (row.kind === "transaction") {
    if (field !== "payee" && field !== "narration") return null;
    return value === (transaction[field] ?? "") ? null : { kind: field, value };
  }
  if (row.kind !== "posting") return null;
  const postingIndex = row.index;
  if (field === "narration") {
    return value === (row.posting.narration ?? "")
      ? null
      : { kind: "posting-narration", postingIndex, value };
  }
  if (field !== "account" || value === (row.posting.account_name ?? "")) {
    return null;
  }
  const account = accounts.find((a) => a.account_name === value);
  return account
    ? { kind: "account", postingIndex, account }
    : `Unknown account: ${value}`;
}

/** The amount to split off a posting, signed like it (only its size is
 * typed), or an error when it isn't a number. The server checks the rest. */
function toSplitAmount(posting: Posting, value: string): string | Error {
  const size = value.trim().replace(/^-/, "");
  if (!AMOUNT.test(size)) {
    return new Error(`Enter an amount to split off, like 30, not "${value}".`);
  }
  return posting.units.amount.startsWith("-") ? `-${size}` : size;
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
    <span
      id={cellId(rowKey, field)}
      aria-current={active === field || undefined}
      className={[styles.editable, className, active === field && styles.active]
        .filter(Boolean)
        .join(" ")}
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
      <span
        role="gridcell"
        className={`${styles.account ?? ""} ${styles.splitLabel ?? ""}`}
      >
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
      className={[
        "ghost",
        styles.reveal,
        edit.active === "narration" && styles.active,
      ]
        .filter(Boolean)
        .join(" ")}
      onClick={() => {
        edit.onEdit("narration");
      }}
    >
      Add narration
    </button>
  );
}

/** Checked when every loaded transaction is selected, partly when some are. */
function SelectAll({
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

/** A read-only cell the keyboard cursor can stand on. */
function Cell({
  rowKey,
  field,
  active,
  onFocus,
  children,
}: {
  rowKey: string;
  field: Field;
  active: Field | null;
  onFocus: (field: Field) => void;
  children: ReactNode;
}) {
  return (
    <span
      id={cellId(rowKey, field)}
      aria-current={active === field || undefined}
      className={active === field ? styles.active : undefined}
      onClick={() => {
        onFocus(field);
      }}
    >
      {children}
    </span>
  );
}

/** A balance or attachment line: its date, tag and account (`children`
 * add to them), its own amount and annotation cells, and Edit. */
function EntryLine({
  tag,
  date,
  account,
  amount,
  annotation,
  editLabel,
  failed,
  top,
  onOpen,
  children,
}: {
  tag: string;
  date: string;
  account: ReactNode;
  amount: ReactNode;
  annotation: ReactNode;
  editLabel: string;
  failed: boolean;
  top: number;
  onOpen: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      role="row"
      className={`${styles.row ?? ""} ${styles.balance ?? ""} ${failed ? (styles.failed ?? "") : ""}`}
      style={{ transform: `translateY(${String(top)}px)` }}
    >
      <span role="gridcell" />
      <span role="gridcell" className={styles.date}>
        {date}
      </span>
      <span role="gridcell" className={styles.description}>
        <span className={styles.balanceTag}>{tag}</span>
        {account}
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
          className={`ghost ${styles.reveal ?? ""}`}
          aria-label={editLabel}
          title="Edit (e)"
          onClick={onOpen}
        >
          Edit
        </button>
      </span>
    </div>
  );
}

type EntryLineProps = {
  rowKey: string;
  accountName: string;
  issue: DoctorIssue | undefined;
  top: number;
  active: Field | null;
  onFocus: (field: Field) => void;
  onOpen: () => void;
};

/** A balance assertion: changed only in its dialog, as anything that
 * changes amounts. */
function BalanceLine({
  assertion,
  accountName,
  issue,
  ...line
}: EntryLineProps & { assertion: BalanceAssertion }) {
  const cell = {
    rowKey: line.rowKey,
    active: line.active,
    onFocus: line.onFocus,
  };
  return (
    <EntryLine
      tag="Balance"
      date={assertion.assertion_date}
      account={
        <Cell field="account" {...cell}>
          <AccountName name={accountName} />
        </Cell>
      }
      amount={
        <Cell field="amount" {...cell}>
          <span>{formatAmount(assertion.amount.amount)}</span>{" "}
          <span className={styles.symbol}>{assertion.amount.symbol}</span>
        </Cell>
      }
      annotation={balanceOff(issue?.details, assertion.amount.symbol)}
      editLabel={`Edit balance of ${accountName}`}
      failed={Boolean(issue)}
      top={line.top}
      onOpen={line.onOpen}
    />
  );
}

/** An attachment: its file and account, and a link to the stored document. */
function AttachmentLine({
  attachment,
  accountName,
  issue,
  ...line
}: EntryLineProps & { attachment: Attachment }) {
  const status = STORAGE_STATUS[attachment.status];
  const file = attachment.original_filename;
  const cell = {
    rowKey: line.rowKey,
    active: line.active,
    onFocus: line.onFocus,
  };
  return (
    <EntryLine
      tag="Attachment"
      date={attachment.attachment_date}
      account={
        <Cell field="account" {...cell}>
          <AccountName name={accountName} />
        </Cell>
      }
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
      failed={Boolean(issue)}
      top={line.top}
      onOpen={line.onOpen}
    >
      <span className={styles.file} title={file}>
        {file}
      </span>
    </EntryLine>
  );
}

function JournalLine({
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
  const className = [
    styles.row,
    row.kind === "transaction" ? styles.header : styles.line,
    row.band && styles.band,
    row.kind === "transaction" && issues && styles.withIssues,
    selected && styles.selected,
  ]
    .filter(Boolean)
    .join(" ");
  const style = { transform: `translateY(${String(top)}px)` };

  if (row.kind === "transaction") {
    return (
      <div
        role="row"
        aria-selected={selected}
        className={className}
        style={style}
      >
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
            className={`ghost ${styles.reveal ?? ""}`}
            title="Edit dates, amounts and postings (e)"
            onClick={onOpen}
          >
            Edit
          </button>
        </span>
      </div>
    );
  }

  if (row.kind === "split") {
    return (
      <div role="row" className={className} style={style}>
        <span role="gridcell" />
        <span role="gridcell" />
        <SplitLine
          posting={row.posting}
          onSplit={onSplitOff}
          onCancel={onCancelSplit}
        />
      </div>
    );
  }

  const { posting } = row;
  return (
    <div role="row" className={className} style={style}>
      <span role="gridcell" />
      <span role="gridcell" />
      <span
        role="gridcell"
        className={`${styles.account ?? ""} ${styles.description ?? ""}`}
      >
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
        <span>{formatAmount(posting.units.amount)}</span>{" "}
        <span className={styles.symbol}>{posting.units.symbol}</span>
      </span>
      <span role="gridcell" className={styles.annotation}>
        <Annotation posting={posting} />
      </span>
      <span role="gridcell" className={styles.actions}>
        {transaction.postings.length > 2 && (
          <button
            type="button"
            className={`ghost ${styles.reveal ?? ""}`}
            title="Merge this posting back into a matching one"
            onClick={onUnsplit}
          >
            Unsplit
          </button>
        )}
        <button
          type="button"
          className={`ghost ${styles.reveal ?? ""}`}
          title="Split off part of this posting into a new one (s)"
          onClick={onSplit}
        >
          Split
        </button>
      </span>
    </div>
  );
}

export function TransactionsPage() {
  const [filters, setFilters] = useFilters();
  const [editing, setEditing] = useState<Editing>(null);
  const [cursor, setCursor] = useState<Cursor>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  /** The last save, to undo: `revert` writes back the values from before
   * it, with the etag the save returned, so a change made elsewhere since is
   * reported, not overwritten. */
  const [undo, setUndo] = useState<{
    label: string;
    revert: () => void;
  } | null>(null);
  /** The posting whose split line is open. */
  const [splitting, setSplitting] = useState<{
    name: string;
    index: number;
  } | null>(null);
  const [selection, setSelection] = useState<Selection>(EMPTY);
  /** The bulk action asking for confirmation. */
  const [asking, setAsking] = useState<"merge" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const issuesView = Boolean(filters.issues);
  const issues = useDoctorIssues().data;
  // The issues view shows exactly what the doctor flagged, loaded by name.
  const flagged = useMemo(
    () =>
      [...(issues?.keys() ?? [])]
        .filter((name) => name.startsWith("transactions/"))
        .sort(),
    [issues],
  );
  const kinds = useMemo(() => shownKinds(filters.show), [filters.show]);
  const showTransactions = kinds.has("transactions");
  const pages = useTransactionPages(filters, !issuesView && showTransactions);
  const byName = useTransactionsByName(
    flagged,
    issuesView && !!issues && showTransactions,
  );
  const query = issuesView ? byName : pages;
  const accounts = useAccounts().data ?? NO_ACCOUNTS;
  const balances = useBalanceAssertions().data;
  const attachments = useAttachments().data;
  const save = useSaveTransaction(setError);
  // The dialog shows its own errors.
  const write = useWriteTransaction();
  const entries = useEntryWrites();
  const [opened, setOpened] = useState<Opened | null>(null);
  /** Edits the entry of a line. */
  const open = (row: Row) => {
    setOpened(
      row.kind === "balance"
        ? { kind: "balance", entry: row.assertion, date: "" }
        : row.kind === "attachment"
          ? { kind: "attachment", entry: row.attachment, date: "" }
          : { kind: "transaction", entry: row.transaction, date: "" },
    );
  };
  /** A new entry, a transaction to start with, dated like the line under
   * the cursor (or today). */
  const create = () => {
    setOpened({
      kind: "transaction",
      entry: null,
      date:
        cursorRow?.kind === "balance"
          ? cursorRow.assertion.assertion_date
          : cursorRow?.kind === "attachment"
            ? cursorRow.attachment.attachment_date
            : (cursorRow?.transaction.transaction_date ??
              new Date().toLocaleDateString("sv")),
    });
  };
  // A new entry can become another kind, on the same date.
  const kindsOfEntry =
    opened && !opened.entry
      ? ENTRY_KINDS.map(([kind, label]) => ({
          label,
          current: opened.kind === kind,
          open: () => {
            setOpened({ kind, entry: null, date: opened.date });
          },
        }))
      : undefined;
  const closeEntry = () => {
    setOpened(null);
    refocusGrid();
  };
  const splitMutation = useSplitPosting(setError);
  const merge = useMergeTransactions(setError);
  const remove = useDeleteTransaction();
  const hasNextPage = !issuesView && pages.hasNextPage;
  const { isFetchingNextPage, fetchNextPage } = pages;
  // Hidden transactions are not loaded at all.
  const loaded = !showTransactions || query.isSuccess;
  const transactions = useMemo(() => {
    if (!showTransactions) return [];
    const loaded = query.data?.pages.flatMap((p) => p.transactions) ?? [];
    return issuesView
      ? loaded.filter((t) => matchesFilters(t, filters))
      : loaded;
  }, [query.data, issuesView, filters, showTransactions]);
  // New entries' currency: the one chosen in the settings, else the
  // newest transaction's.
  const symbol =
    getDefaultCurrency() ?? transactions[0]?.postings[0]?.units.symbol ?? "CHF";
  const accountNames = useMemo(
    () => new Map(accounts.map((a) => [a.name, a.account_name])),
    [accounts],
  );
  const order = useMemo(() => transactions.map((t) => t.name), [transactions]);
  // A balance's or attachment's account; a new one's is the account
  // filtered on, if any.
  const entryAccount =
    opened && opened.kind !== "transaction"
      ? opened.entry
        ? (accountNames.get(opened.entry.account) ?? "")
        : (filters.account_name ?? "")
      : "";
  // A filter change clears the selection: hidden transactions never stay
  // selected for a bulk action.
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    setSelection(EMPTY);
  }, [filterKey]);
  const select = (name: string, range: boolean) => {
    setSelection((s) => (range ? extendTo(s, order, name) : toggle(s, name)));
  };
  // The API cannot filter balance assertions and attachments yet, so the
  // filters apply here. Neither has unassigned postings, nor (attachments) a
  // currency: those filters hide them.
  const shownDated = useMemo(() => {
    const { from_date, to_date, account_name, currency, unassigned } = filters;
    const matches = (
      name: string,
      date: string,
      account: string,
      symbol: string | null,
    ) => {
      const accountName = accountNames.get(account) ?? "";
      return (
        !unassigned &&
        (!from_date || date >= from_date) &&
        (!to_date || date <= to_date) &&
        (!account_name ||
          accountName === account_name ||
          accountName.startsWith(`${account_name}:`)) &&
        (!currency || symbol === currency) &&
        (!issuesView || issues?.has(name) === true)
      );
    };
    return {
      balances: kinds.has("balances")
        ? (balances ?? []).filter((b) =>
            matches(b.name, b.assertion_date, b.account, b.amount.symbol),
          )
        : [],
      attachments: kinds.has("attachments")
        ? (attachments ?? []).filter((a) =>
            matches(a.name, a.attachment_date, a.account, null),
          )
        : [],
    };
  }, [balances, attachments, accountNames, filters, issuesView, issues, kinds]);
  const rows = useMemo(
    () =>
      journalRows(transactions, splitting, {
        ...shownDated,
        complete: loaded && !hasNextPage,
      }),
    [transactions, splitting, shownDated, loaded, hasNextPage],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) =>
      rows[i]?.kind === "transaction" ||
      rows[i]?.kind === "balance" ||
      rows[i]?.kind === "attachment"
        ? HEADER_HEIGHT
        : LINE_HEIGHT,
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 12,
  });
  const items = virtualizer.getVirtualItems();
  const lastIndex = items.at(-1)?.index ?? 0;

  // Prefetch the next page well before the user reaches the end.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && lastIndex >= rows.length - 100) {
      void fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, lastIndex, rows.length]);

  // Only transaction lines are edited in the journal.
  const editingRow = editing && rows.find((r) => r.key === editing.key);
  const pickingDate = isTxRow(editingRow)
    ? editingRow.transaction.transaction_date
    : undefined;

  // Accounts used in the latest transactions rank higher in the picker.
  const recent = useMemo(() => {
    const seen = new Set<string>();
    for (const t of transactions.slice(0, 200)) {
      for (const p of t.postings) if (p.account_name) seen.add(p.account_name);
      if (seen.size >= 30) break;
    }
    return [...seen];
  }, [transactions]);
  const accountOptions = useMemo(
    () => accountOptionsFor(accounts, pickingDate, recent),
    [accounts, pickingDate, recent],
  );

  const apply = (row: TxRow, edit: Edit) => {
    setError(null);
    const before = row.transaction;
    const next = applyEdit(before, edit);
    save.mutate(next, {
      onSuccess: (saved) => {
        setUndo({
          label: saved.payee ?? "transaction",
          revert: () => {
            save.mutate({
              transaction: { ...before, etag: saved.etag },
              mask: next.mask,
            });
          },
        });
      },
    });
  };

  const undoLast = () => {
    if (!undo) return;
    setUndo(null);
    setError(null);
    undo.revert();
  };

  /** Moves the keyboard cursor and scrolls its row into view. */
  const goTo = (next: Cursor) => {
    setCursor(next);
    const index = next ? rows.findIndex((r) => r.key === next.key) : -1;
    if (index >= 0) virtualizer.scrollToIndex(index, { align: "auto" });
  };

  /** Gives the keyboard back to the grid when an edit left focus nowhere. */
  const refocusGrid = () => {
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        scrollRef.current?.focus({ preventScroll: true });
      }
    });
  };

  const finishEdit = (
    row: TxRow,
    field: Field,
    value: string | null,
    exit: Exit,
  ) => {
    setEditing(null);
    const move = EXIT_MOVES[exit];
    if (move) goTo(moveCursor(rows, cursor, move));
    refocusGrid();
    if (value === null) return;
    const edit = toEdit(row, field, value, accounts);
    if (typeof edit === "string") setError(edit);
    else if (edit) apply(row, edit);
  };

  const cursorRow = cursor && rows.find((r) => r.key === cursor.key);
  const startEditing = (seed?: string) => {
    const field = fieldAt(cursorRow ?? undefined, cursor?.column ?? 0);
    if (cursor && field && isTxRow(cursorRow)) {
      setEditing({ key: cursor.key, field, ...(seed && { seed }) });
    }
  };

  const ARROWS: Record<string, Move> = {
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
  };
  const onGridKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      e.key.toLowerCase() === "z"
    ) {
      e.preventDefault();
      undoLast();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSelection(selectAll(order));
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrow = ARROWS[e.key];
    let handled = true;
    if (e.shiftKey && (arrow === "up" || arrow === "down")) {
      // Extends the selection from the transaction under the cursor.
      const next = moveCursor(rows, cursor, arrow);
      const from = isTxRow(cursorRow) && cursorRow.transaction.name;
      const to = rows.find((r) => r.key === next?.key);
      if (isTxRow(to)) {
        setSelection((s) => {
          const anchored = s.anchor || !from ? s : toggle(s, from);
          return extendTo(anchored, order, to.transaction.name);
        });
      }
      goTo(next);
    } else if (arrow) {
      goTo(moveCursor(rows, cursor, arrow));
    } else if (e.key === "Tab") {
      const next = moveCursor(rows, cursor, e.shiftKey ? "prev" : "next");
      // At either end, Tab leaves the grid as usual.
      if (next?.key === cursor?.key && next?.column === cursor?.column) return;
      goTo(next);
    } else if (e.key === "Enter" || e.key === "F2") {
      startEditing();
    } else if (e.key === "u") {
      goTo(
        findNext(
          rows,
          cursor,
          (r) => r.kind === "posting" && !r.posting.account,
        ) ?? cursor,
      );
    } else if (e.key === "i") {
      goTo(
        findNext(
          rows,
          cursor,
          (r) =>
            (r.kind === "transaction" &&
              issues?.has(r.transaction.name) === true) ||
            (r.kind === "balance" && issues?.has(r.assertion.name) === true) ||
            (r.kind === "attachment" &&
              issues?.has(r.attachment.name) === true),
        ) ?? cursor,
      );
    } else if (e.key === "e") {
      if (cursorRow) open(cursorRow);
    } else if (e.key === "n") {
      create();
    } else if (e.key === "s") {
      if (cursorRow?.kind === "posting") {
        setSplitting({
          name: cursorRow.transaction.name,
          index: cursorRow.index,
        });
      }
    } else if (e.key === " ") {
      if (isTxRow(cursorRow)) {
        select(cursorRow.transaction.name, false);
      }
    } else if (
      (e.key === "Delete" || e.key === "Backspace") &&
      selection.names.size > 0
    ) {
      setAsking("delete");
    } else if (e.key === "Escape" && selection.names.size > 0) {
      setSelection(EMPTY);
    } else if (e.key === "?") {
      setShowShortcuts(true);
    } else if (e.key.length === 1) {
      startEditing(e.key);
    } else {
      handled = false;
    }
    if (handled) e.preventDefault();
  };

  const selected = transactions.filter((t) => selection.names.has(t.name));

  /** Assigns the account to the one unassigned posting of each selected
   * transaction. Those with several are skipped: which one is meant is for
   * the user to say. Skipped and failed ones stay selected. */
  const assignAccount = async (accountName: string) => {
    setError(null);
    const account = accounts.find((a) => a.account_name === accountName);
    if (!account) {
      setError(`Unknown account: ${accountName}`);
      return;
    }
    const unassigned = (t: Transaction) =>
      t.postings.filter((p) => !p.account).length;
    const skipped = selected.filter((t) => unassigned(t) > 1);
    const targets = selected.filter((t) => unassigned(t) === 1);
    const results = await Promise.allSettled(
      targets.map((t) =>
        save.mutateAsync(
          applyEdit(t, {
            kind: "account",
            postingIndex: t.postings.findIndex((p) => !p.account),
            account,
          }),
        ),
      ),
    );
    const failed = results.flatMap((result, i) =>
      result.status === "rejected" && targets[i]
        ? [[targets[i], errorMessage(result.reason)] as const]
        : [],
    );
    setSelection({
      names: new Set(
        [...skipped, ...failed.map(([t]) => t)].map((t) => t.name),
      ),
      anchor: null,
    });
    const payee = (t: Transaction) => t.payee ?? t.transaction_date;
    const report = [
      ...failed.map(([t, message]) => `Could not save ${payee(t)}: ${message}`),
      ...(skipped.length > 0
        ? [
            `Skipped ${skipped.map(payee).join(", ")}: more than one unassigned posting.`,
          ]
        : []),
    ];
    if (report.length > 0) setError(report.join(" "));
  };

  /** Deletes the selected transactions; failed ones stay selected. */
  const deleteSelected = async () => {
    setError(null);
    const targets = selected;
    const results = await Promise.allSettled(
      targets.map((t) => remove.mutateAsync(t)),
    );
    const failed = results.flatMap((result, i) =>
      result.status === "rejected" && targets[i]
        ? [[targets[i], errorMessage(result.reason)] as const]
        : [],
    );
    setSelection({ names: new Set(failed.map(([t]) => t.name)), anchor: null });
    if (failed.length > 0) {
      setError(
        failed
          .map(([t, message]) => `Could not delete ${describe(t)}: ${message}`)
          .join(" "),
      );
    }
  };

  /** Splits a posting (or, without an amount, unsplits it) on the server.
   * After a split the cursor goes to the new unassigned posting, ready to
   * categorize. Undo writes the postings from before back. */
  const runSplit = (
    transaction: Transaction,
    postingIndex: number,
    amount?: string,
  ) => {
    setError(null);
    splitMutation.mutate(
      { transaction, postingIndex, ...(amount !== undefined && { amount }) },
      {
        onSuccess: (saved) => {
          if (amount !== undefined) {
            goTo({
              key: `${saved.name}#${String(postingIndex + 1)}`,
              column: 0,
            });
          }
          refocusGrid();
          setUndo({
            label: saved.payee ?? "transaction",
            revert: () => {
              save.mutate({
                transaction: { ...transaction, etag: saved.etag },
                mask: "postings",
              });
            },
          });
        },
      },
    );
  };

  return (
    <AccountOptionsContext value={accountOptions}>
      <section className={styles.page}>
        <header className={styles.pageHeader}>
          <h1>Transactions</h1>
          {showTransactions && query.isSuccess && (
            <span className={styles.count}>
              {transactions.length}
              {hasNextPage ? "+" : ""}{" "}
              {transactions.length === 1 && !hasNextPage
                ? "transaction"
                : "transactions"}
            </span>
          )}
          <button
            type="button"
            className={`primary ${styles.newButton ?? ""}`}
            title="New transaction, balance or attachment (n)"
            onClick={create}
          >
            New
          </button>
          <button
            type="button"
            className={`ghost ${styles.shortcutsButton ?? ""}`}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => {
              setShowShortcuts(true);
            }}
          >
            <kbd>?</kbd> Shortcuts
          </button>
        </header>
        {editing ? (
          <div
            className={`${styles.toast ?? ""} ${selection.names.size > 0 ? (styles.raised ?? "") : ""}`}
          >
            Enter to save · Esc to cancel
          </div>
        ) : (
          undo && (
            <div
              role="status"
              className={`${styles.toast ?? ""} ${selection.names.size > 0 ? (styles.raised ?? "") : ""}`}
            >
              Saved {undo.label}.
              <button
                type="button"
                className={`ghost ${styles.undo ?? ""}`}
                onClick={undoLast}
              >
                Undo
              </button>
            </div>
          )
        )}
        {opened?.kind === "transaction" && (
          <TransactionDialog
            entry={opened.entry}
            date={opened.date}
            symbol={symbol}
            kinds={kindsOfEntry}
            known={transactions}
            accounts={accounts}
            recent={recent}
            onSave={async (body, mask) => {
              setError(null);
              const before = opened.entry;
              const saved = await write.mutateAsync({
                body,
                ...(before && {
                  update: { name: before.name, etag: before.etag, mask },
                }),
              });
              setCursor({ key: saved.name, column: 0 });
              setUndo({
                label: saved.payee ?? "transaction",
                revert: () => {
                  if (before) {
                    save.mutate({
                      transaction: { ...before, etag: saved.etag },
                      mask,
                    });
                  } else {
                    remove.mutate(saved, {
                      onError: (e) => {
                        setError(`Could not undo: ${errorMessage(e)}`);
                      },
                    });
                  }
                },
              });
            }}
            onDelete={async () => {
              setError(null);
              if (opened.entry) await remove.mutateAsync(opened.entry);
            }}
            onClose={closeEntry}
          />
        )}
        {opened?.kind === "balance" && (
          <BalanceDialog
            entry={opened.entry}
            accountName={entryAccount}
            issue={
              opened.entry ? issues?.get(opened.entry.name)?.[0] : undefined
            }
            checked={issues !== undefined}
            date={opened.date}
            symbol={symbol}
            accounts={accounts}
            recent={recent}
            kinds={kindsOfEntry}
            onSave={async (body) => {
              setError(null);
              const saved = await entries.saveBalance(opened.entry, body);
              setCursor({ key: saved.name, column: 0 });
            }}
            onDelete={async () => {
              if (opened.entry) await entries.deleteBalance(opened.entry);
            }}
            onClose={closeEntry}
          />
        )}
        {opened?.kind === "attachment" && (
          <AttachmentDialog
            entry={opened.entry}
            accountName={entryAccount}
            date={opened.date}
            accounts={accounts}
            recent={recent}
            kinds={kindsOfEntry}
            onSave={async (stored, body) => {
              setError(null);
              const saved = await entries.saveAttachment(stored, body);
              setCursor({ key: saved.name, column: 0 });
              return saved;
            }}
            onUpload={(stored, file) => entries.upload(stored, file)}
            onDelete={async () => {
              if (opened.entry) await entries.deleteAttachment(opened.entry);
            }}
            onClose={closeEntry}
          />
        )}
        {showShortcuts && (
          <ShortcutsDialog
            onClose={() => {
              setShowShortcuts(false);
            }}
          />
        )}
        <FilterBar
          filters={filters}
          setFilters={setFilters}
          issueCount={issues?.size}
        />
        {selection.names.size > 0 && (
          <BulkBar
            count={selection.names.size}
            onClear={() => {
              setSelection(EMPTY);
            }}
          >
            <AssignAccount
              onAssign={(accountName) => {
                void assignAccount(accountName);
              }}
            />
            {selected.length === 2 && (
              <button
                type="button"
                onClick={() => {
                  setAsking("merge");
                }}
              >
                Merge
              </button>
            )}
            <button
              type="button"
              className={styles.danger}
              onClick={() => {
                setAsking("delete");
              }}
            >
              Delete
            </button>
          </BulkBar>
        )}
        {asking === "delete" && selected.length > 0 && (
          <DeleteDialog
            transactions={selected}
            onDelete={() => {
              void deleteSelected();
            }}
            onClose={() => {
              setAsking(null);
            }}
          />
        )}
        {asking === "merge" && selected[0] && selected[1] && (
          <MergeDialog
            pair={[selected[0], selected[1]]}
            onKeep={(primary, secondary) => {
              setError(null);
              merge.mutate(
                { primary, secondary },
                {
                  onSuccess: () => {
                    setSelection(EMPTY);
                  },
                },
              );
            }}
            onClose={() => {
              setAsking(null);
            }}
          />
        )}
        {(error ?? query.isError) && (
          <div className="banner">
            <span role="alert">{error ?? "Could not load transactions."}</span>
            {error && (
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  setError(null);
                }}
              >
                Dismiss
              </button>
            )}
          </div>
        )}
        <div className={styles.card}>
          <div
            ref={scrollRef}
            role="grid"
            aria-label="Transactions"
            aria-activedescendant={
              cursor && fieldAt(cursorRow ?? undefined, cursor.column)
                ? cellId(
                    cursor.key,
                    fieldAt(cursorRow ?? undefined, cursor.column) ?? "payee",
                  )
                : undefined
            }
            tabIndex={0}
            className={`${styles.grid ?? ""} ${selection.names.size > 0 ? (styles.selecting ?? "") : ""}`}
            onKeyDown={onGridKey}
          >
            <div role="rowgroup" className={styles.head}>
              <div role="row" className={styles.row}>
                <span role="columnheader" className={styles.check}>
                  <SelectAll
                    selected={selection.names.size}
                    total={order.length}
                    onChange={(all) => {
                      setSelection(all ? selectAll(order) : EMPTY);
                    }}
                  />
                </span>
                <span role="columnheader">Date</span>
                <span role="columnheader">Description / Account</span>
                <span role="columnheader" className={styles.amount}>
                  Amount
                </span>
                <span role="columnheader">Cost / Price</span>
                <span role="columnheader" />
              </div>
            </div>
            {showTransactions && query.isPending && (
              <p className={styles.status}>Loading transactions…</p>
            )}
            {loaded && rows.length === 0 && (
              <p className={styles.status}>
                {issuesView
                  ? "No issues match these filters."
                  : showTransactions
                    ? "No transactions match these filters."
                    : "Nothing matches these filters."}
              </p>
            )}
            <div
              role="rowgroup"
              className={styles.body}
              style={{ height: virtualizer.getTotalSize() }}
            >
              {items.map((item) => {
                const row = rows[item.index];
                if (row?.kind === "attachment") {
                  return (
                    <AttachmentLine
                      key={row.key}
                      rowKey={row.key}
                      active={
                        cursor?.key === row.key
                          ? fieldAt(row, cursor.column)
                          : null
                      }
                      onFocus={() => {
                        setCursor({ key: row.key, column: 0 });
                      }}
                      attachment={row.attachment}
                      accountName={
                        accountNames.get(row.attachment.account) ??
                        row.attachment.account
                      }
                      issue={issues?.get(row.attachment.name)?.[0]}
                      top={item.start}
                      onOpen={() => {
                        open(row);
                      }}
                    />
                  );
                }
                if (row?.kind === "balance") {
                  return (
                    <BalanceLine
                      key={row.key}
                      rowKey={row.key}
                      active={
                        cursor?.key === row.key
                          ? fieldAt(row, cursor.column)
                          : null
                      }
                      onFocus={(field) => {
                        setCursor({
                          key: row.key,
                          column: field === "amount" ? 1 : 0,
                        });
                      }}
                      assertion={row.assertion}
                      accountName={
                        accountNames.get(row.assertion.account) ??
                        row.assertion.account
                      }
                      issue={issues?.get(row.assertion.name)?.[0]}
                      top={item.start}
                      onOpen={() => {
                        open(row);
                      }}
                    />
                  );
                }
                return (
                  row && (
                    <JournalLine
                      key={row.key}
                      row={row}
                      top={item.start}
                      issues={issues?.get(row.transaction.name)}
                      editing={editing?.key === row.key ? editing : null}
                      active={
                        cursor?.key === row.key
                          ? fieldAt(row, cursor.column)
                          : null
                      }
                      onEdit={(field) => {
                        setCursor({
                          key: row.key,
                          column: fieldAt(row, 1) === field ? 1 : 0,
                        });
                        setEditing({ key: row.key, field });
                      }}
                      onDone={(field, value, exit) => {
                        finishEdit(row, field, value, exit);
                      }}
                      onSplit={() => {
                        if (row.kind === "posting") {
                          setSplitting({
                            name: row.transaction.name,
                            index: row.index,
                          });
                        }
                      }}
                      onUnsplit={() => {
                        if (row.kind === "posting") {
                          runSplit(row.transaction, row.index);
                        }
                      }}
                      onOpen={() => {
                        open(row);
                      }}
                      onInsert={() => {
                        setOpened({
                          kind: "transaction",
                          entry: null,
                          date: row.transaction.transaction_date,
                        });
                      }}
                      onSplitOff={(value) => {
                        if (row.kind !== "split") return;
                        const amount = toSplitAmount(row.posting, value);
                        if (amount instanceof Error) {
                          setError(amount.message);
                          return;
                        }
                        setSplitting(null);
                        runSplit(row.transaction, row.index, amount);
                      }}
                      onCancelSplit={() => {
                        setSplitting(null);
                        refocusGrid();
                      }}
                      selected={selection.names.has(row.transaction.name)}
                      onSelect={(range) => {
                        select(row.transaction.name, range);
                      }}
                    />
                  )
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </AccountOptionsContext>
  );
}
