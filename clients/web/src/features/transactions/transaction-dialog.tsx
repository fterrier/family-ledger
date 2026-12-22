import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  type InputHTMLAttributes,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { api, ApiError, errorMessage } from "../../lib/api";
import { AccountPicker } from "./account-picker";
import { type TransactionInput, transactionId } from "./api";
import { type Account, accountOptionsFor } from "./edit";
import { formatAmount } from "./format";
import type { Transaction } from "./rows";
import styles from "./transaction-dialog.module.css";

type Line = {
  /** Keeps a line's own state (cost and price shown) as lines come and go. */
  id: number;
  account: string;
  amount: string;
  symbol: string;
  cost: string;
  price: string;
  narration: string | null;
};
type Draft = {
  transaction_date: string;
  payee: string;
  narration: string;
  /** The postings, then always one empty line to type a new one in. */
  postings: Line[];
};

/** Every field the dialog edits, as the update mask. */
const MASK = "transaction_date,payee,narration,postings";
const MONEY = /^(-?(?:\d+\.?\d*|\.\d+))\s+(\S+)$/;
const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;

const moneyText = (m: { amount: string; symbol: string } | null | undefined) =>
  m ? `${m.amount} ${m.symbol}` : "";

let lastId = 0;
const line = (symbol: string, fill: Partial<Line> = {}): Line => ({
  id: ++lastId,
  account: "",
  amount: "",
  symbol,
  cost: "",
  price: "",
  narration: null,
  ...fill,
});
const isEmpty = (l: Line) => !l.account && !l.amount && !l.cost && !l.price;
/** A line with neither account nor amount is not a posting. */
const isPosting = (l: Line) => Boolean(l.account.trim() || l.amount.trim());

/** The lines, ending with exactly one empty line. */
function withNewLine(lines: Line[]): Line[] {
  const kept = lines.filter((l, i) => !isEmpty(l) || i === lines.length - 1);
  const last = kept.at(-1);
  return last && isEmpty(last)
    ? kept
    : [...kept, line(last?.symbol ?? lines.at(-1)?.symbol ?? "CHF")];
}

/** The postings the dialog edits: the unassigned remainder is the server's. */
const toDraft = (t: Transaction): Draft => ({
  transaction_date: t.transaction_date,
  payee: t.payee ?? "",
  narration: t.narration ?? "",
  postings: withNewLine(
    t.postings
      .filter((p) => p.account)
      .map((p) =>
        line(p.units.symbol, {
          account: p.account_name ?? "",
          amount: p.units.amount,
          cost: moneyText(p.cost),
          price: moneyText(p.price),
          narration: p.narration ?? null,
        }),
      ),
  ),
});

/** The transaction the draft describes, or what is wrong with it. Only light
 * checks: the server validates the rest. A posting without an amount gets
 * the rest (server-side). */
function fromDraft(
  draft: Draft,
  accounts: readonly Account[],
): TransactionInput | Error {
  const postings: TransactionInput["postings"] = [];
  for (const [i, p] of draft.postings.entries()) {
    if (!isPosting(p)) continue;
    const n = String(i + 1);
    const name = p.account.trim();
    const amount = p.amount.trim();
    const account = accounts.find((a) => a.account_name === name);
    if (name && !account)
      return new Error(`Posting ${n}: no account "${name}".`);
    if (amount && !AMOUNT.test(amount)) {
      return new Error(`Posting ${n}: the amount is a number, like -12.50.`);
    }
    const money = (label: string, text: string) => {
      if (!text.trim()) return null;
      const m = MONEY.exec(text.trim());
      return m?.[1] && m[2]
        ? { amount: m[1], symbol: m[2] }
        : new Error(
            `Posting ${n}: the ${label} is an amount and a currency, like 200 CHF.`,
          );
    };
    const cost = money("cost", p.cost);
    const price = money("price", p.price);
    if (cost instanceof Error) return cost;
    if (price instanceof Error) return price;
    postings.push({
      account: account?.name ?? null,
      ...(amount && { units: { amount, symbol: p.symbol.trim() } }),
      cost,
      price,
      narration: p.narration,
    });
  }
  return {
    transaction_date: draft.transaction_date,
    payee: draft.payee || null,
    narration: draft.narration || null,
    postings,
  };
}

/** What the server would store (validate_only): the created transaction,
 * or the update of `transaction`. Without the etag: the preview follows the
 * current version. */
async function preview(
  transaction: Transaction | null,
  body: TransactionInput,
): Promise<Transaction> {
  const { data, error } = transaction
    ? await api.PATCH("/transactions/{transaction}", {
        params: {
          path: { transaction: transactionId(transaction.name) },
          query: { update_mask: MASK, validate_only: true },
        },
        body: { ...body, etag: null },
      })
    : await api.POST("/transactions", {
        params: { query: { validate_only: true } },
        body,
      });
  if (!data) throw new ApiError(error);
  return data;
}

/** The draft a moment after the last keystroke, to preview it. */
function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [value, ms]);
  return settled;
}

/** The server's preview of the draft (the stored transaction while it is
 * unchanged), and what is wrong with the draft, if anything. */
function usePreview(
  transaction: Transaction | null,
  draft: Draft,
  changed: boolean,
  accounts: readonly Account[],
) {
  const settled = useSettled(draft);
  const next = useMemo(() => fromDraft(settled, accounts), [settled, accounts]);
  const query = useQuery({
    queryKey: ["transaction-preview", transaction?.name ?? null, next],
    enabled: changed && !(next instanceof Error),
    retry: false,
    gcTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => {
      if (next instanceof Error) throw next;
      return preview(transaction, next);
    },
  });
  const problem =
    changed && next instanceof Error
      ? next.message
      : changed && query.error
        ? errorMessage(query.error)
        : null;
  return { shown: changed ? query.data : transaction, problem };
}

/** The payee, suggesting the payees of the `known` transactions. */
function Payee({
  draft,
  set,
  known,
}: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  known: readonly Transaction[];
}) {
  const options = useMemo(() => {
    const payees = new Set(known.flatMap((t) => (t.payee ? [t.payee] : [])));
    return { open: [...payees], closed: [], recent: [] };
  }, [known]);
  return (
    <AccountPicker
      suggestOnFocus={false}
      aria-label="Payee"
      placeholder="Payee"
      options={options}
      value={draft.payee}
      onValueChange={(payee) => {
        set({ payee });
      }}
    />
  );
}

/** An amount, shown formatted (from its text, exactly) except while edited. */
function AmountInput({
  value,
  onValue,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onValue: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  // Starting to edit swaps in the exact text: select it all, as a
  // spreadsheet does, so typing replaces it.
  useLayoutEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);
  return (
    <input
      {...props}
      ref={ref}
      inputMode="decimal"
      value={editing || !AMOUNT.test(value) ? value : formatAmount(value)}
      onFocus={() => {
        setEditing(true);
      }}
      onBlur={() => {
        setEditing(false);
      }}
      onChange={(e) => {
        onValue(e.target.value);
      }}
    />
  );
}

/** The postings, laid out like journal lines, and the server's remainder as
 * the last line. */
function Postings({
  transaction,
  known,
  draft,
  changed,
  set,
  accounts,
  recent,
}: {
  transaction: Transaction | null;
  known: readonly Transaction[];
  draft: Draft;
  changed: boolean;
  set: (patch: Partial<Draft>) => void;
  accounts: readonly Account[];
  recent: readonly string[];
}) {
  const table = useRef<HTMLDivElement>(null);
  const [withCost, setWithCost] = useState<ReadonlySet<number>>(new Set());
  const options = useMemo(
    () => accountOptionsFor(accounts, draft.transaction_date, recent),
    [accounts, draft.transaction_date, recent],
  );
  const { shown, problem } = usePreview(transaction, draft, changed, accounts);
  const { postings } = draft;
  const change = (i: number, patch: Partial<Line>) => {
    set({
      postings: withNewLine(
        postings.map((p, j) => (j === i ? { ...p, ...patch } : p)),
      ),
    });
  };
  /** Focuses a field of a line, once it is drawn. */
  const focus = (i: number, field: "account" | "amount") => {
    requestAnimationFrame(() => {
      table.current
        ?.querySelector<HTMLInputElement>(
          `[aria-label="Posting ${String(i + 1)} ${field}"]`,
        )
        ?.focus();
    });
  };
  // The server's amount for each posting line, in the order sent.
  const served: (string | undefined)[] = [];
  let k = 0;
  for (const p of postings) {
    served.push(isPosting(p) ? shown?.postings[k++]?.units.amount : undefined);
  }
  const remainder = shown?.postings.filter((p) => !p.account) ?? [];
  const newLine = postings.length - 1;
  const anyPosting = postings.some(isPosting);
  const anyCost = postings.some(
    (p) => Boolean(p.cost || p.price) || withCost.has(p.id),
  );
  // With no accounts yet, the accounts the payee's last transaction used.
  const last = known.find((t) => t.payee && t.payee === draft.payee);
  const template = postings.every((l) => !l.account.trim())
    ? (last?.postings.flatMap((p) => (p.account_name ? [p] : [])) ?? [])
    : [];

  return (
    <div ref={table} className={styles.table}>
      <div className={`${styles.line ?? ""} ${styles.head ?? ""}`} aria-hidden>
        <span>Account</span>
        <span className={styles.right}>Amount</span>
        <span>{anyCost && "Cost / price"}</span>
        <span />
      </div>
      {postings.map((p, i) => {
        const n = `Posting ${String(i + 1)}`;
        const isNew = i === newLine;
        const showCost = Boolean(p.cost || p.price) || withCost.has(p.id);
        const rest = served[i];
        return (
          <div key={p.id} className={styles.line}>
            <AccountPicker
              suggestOnFocus={false}
              aria-label={`${n} account`}
              placeholder={isNew ? "Add a posting…" : "Unassigned"}
              options={options}
              value={p.account}
              onValueChange={(account) => {
                change(i, { account });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") focus(i, "amount");
              }}
            />
            <div className={styles.amount}>
              <AmountInput
                aria-label={`${n} amount`}
                placeholder={
                  !p.amount && p.account
                    ? rest
                      ? formatAmount(rest)
                      : "rest"
                    : ""
                }
                title={
                  p.account && !p.amount
                    ? "Left empty, it takes whatever balances the transaction"
                    : undefined
                }
                value={p.amount}
                onValue={(amount) => {
                  change(i, { amount });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") focus(i + 1, "account");
                }}
              />
              <input
                aria-label={`${n} currency`}
                className={styles.symbol}
                tabIndex={-1}
                hidden={isNew && isEmpty(p)}
                value={p.symbol}
                onChange={(e) => {
                  change(i, { symbol: e.target.value.toUpperCase() });
                }}
              />
            </div>
            <div className={styles.cost}>
              {showCost ? (
                <>
                  <input
                    aria-label={`${n} cost`}
                    placeholder="{cost}"
                    value={p.cost}
                    onChange={(e) => {
                      change(i, { cost: e.target.value });
                    }}
                  />
                  <input
                    aria-label={`${n} price`}
                    placeholder="@ price"
                    value={p.price}
                    onChange={(e) => {
                      change(i, { price: e.target.value });
                    }}
                  />
                </>
              ) : (
                !isNew && (
                  <button
                    type="button"
                    className={`ghost ${styles.onHover ?? ""}`}
                    tabIndex={-1}
                    aria-label={`Add cost or price to posting ${String(i + 1)}`}
                    onClick={() => {
                      setWithCost((s) => new Set(s).add(p.id));
                    }}
                  >
                    Add cost or price
                  </button>
                )
              )}
            </div>
            <span>
              {!isNew && (
                <button
                  type="button"
                  className={`ghost ${styles.onHover ?? ""}`}
                  tabIndex={-1}
                  aria-label={`Remove posting ${String(i + 1)}`}
                  onClick={() => {
                    set({
                      postings: withNewLine(postings.filter((_, j) => j !== i)),
                    });
                  }}
                >
                  Remove
                </button>
              )}
            </span>
          </div>
        );
      })}
      {last && template.length > 0 && (
        <p className={styles.template}>
          <span>
            Last time: {template.map((p) => p.account_name).join(", ")}
          </span>
          <button
            type="button"
            className={`ghost ${styles.use ?? ""}`}
            aria-label={`Use the accounts of ${String(last.payee)}`}
            onClick={() => {
              set({
                postings: withNewLine(
                  template.map((p) =>
                    line(p.units.symbol, { account: p.account_name ?? "" }),
                  ),
                ),
              });
              focus(0, "amount");
            }}
          >
            Use these accounts
          </button>
        </p>
      )}
      <div role="status" aria-label="Remainder" className={styles.remainder}>
        {!anyPosting ? null : !shown ? (
          changed && <span className={styles.note}>Checking…</span>
        ) : remainder.length ? (
          remainder.map((r) => (
            <div key={r.units.symbol} className={styles.line}>
              <span className={styles.unassigned}>Unassigned</span>{" "}
              <span className={styles.rest}>
                <span>{formatAmount(r.units.amount)}</span>{" "}
                <span>{r.units.symbol}</span>
              </span>{" "}
              <span>
                <button
                  type="button"
                  className={`ghost ${styles.assign ?? ""}`}
                  onClick={() => {
                    change(newLine, {
                      amount: r.units.amount,
                      symbol: r.units.symbol,
                    });
                    focus(newLine, "account");
                  }}
                >
                  Assign
                </button>
              </span>
            </div>
          ))
        ) : (
          <span className={styles.note}>Balanced</span>
        )}
      </div>
      {problem && (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      )}
    </div>
  );
}

/** The dialog for one transaction: editing `transaction`, or a new one on
 * `date` (new posting lines in `symbol`). Payees and their accounts are
 * suggested from the `known` transactions, newest first. */
export function TransactionDialog({
  transaction,
  date,
  symbol,
  known,
  accounts,
  recent,
  onSave,
  onDelete,
  onClose,
}: {
  transaction: Transaction | null;
  date: string;
  symbol: string;
  known: readonly Transaction[];
  accounts: readonly Account[];
  recent: readonly string[];
  /** Writes the transaction; the mask is for an update. */
  onSave: (body: TransactionInput, mask: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<Draft>(() =>
    transaction
      ? toDraft(transaction)
      : {
          transaction_date: date,
          payee: "",
          narration: "",
          postings: [line(symbol)],
        },
  );
  const fields: Field<Draft>[] = [
    {
      key: "payee",
      placement: "title",
      render: (draft, set) => <Payee draft={draft} set={set} known={known} />,
    },
    {
      key: "narration",
      label: "Narration",
      type: "text",
      placement: "title",
      placeholder: "Add a narration",
    },
    {
      key: "transaction_date",
      label: "Date",
      type: "date",
      placement: "corner",
    },
    {
      key: "postings",
      placement: "body",
      render: (draft, set) => (
        <Postings
          transaction={transaction}
          known={known}
          draft={draft}
          changed={JSON.stringify(draft) !== JSON.stringify(initial)}
          set={set}
          accounts={accounts}
          recent={recent}
        />
      ),
    },
  ];
  return (
    <EditDialog
      title={transaction ? "Edit transaction" : "New transaction"}
      saveLabel={transaction ? "Save" : "Create"}
      fields={fields}
      initial={initial}
      onSave={async (draft) => {
        const body = fromDraft(draft, accounts);
        if (body instanceof Error) throw body;
        await onSave(body, MASK);
      }}
      {...(transaction && {
        onDelete: { label: "Delete transaction", run: onDelete },
      })}
      onClose={onClose}
    />
  );
}
