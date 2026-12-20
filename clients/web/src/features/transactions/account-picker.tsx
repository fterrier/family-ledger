import {
  createContext,
  type InputHTMLAttributes,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Match, rankAccounts } from "./fuzzy";
import styles from "./transactions.module.css";

/** The accounts to pick from: open on the date being edited, closed on it
 * (shown, not pickable), and recently used (ranked higher). */
export type AccountOptions = {
  open: readonly string[];
  closed: readonly string[];
  recent: readonly string[];
};

export const AccountOptionsContext = createContext<AccountOptions>({
  open: [],
  closed: [],
  recent: [],
});

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "list" | "value"
> & {
  options: AccountOptions;
  /** Makes the input controlled. */
  value?: string;
  /** Called with the text as it's typed, and with the account picked. */
  onValueChange?: (value: string) => void;
  /** Called after an option is clicked. */
  onPick?: (input: HTMLInputElement) => void;
};

/** An account input with a fuzzy-matching list. Enter or Tab takes the
 * highlighted account, then does what it does on the input. */
export function AccountPicker({
  options,
  value,
  defaultValue,
  onValueChange,
  onPick,
  onKeyDown,
  onFocus,
  onBlur,
  style,
  ...props
}: Props) {
  const id = useId().replace(/[^\w-]/g, "");
  const anchor = `--picker-${id}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(() => String(defaultValue ?? ""));
  const text = value ?? typed;
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState(text.trim() ? 0 : -1);

  const open = useMemo(
    () => rankAccounts(text, options.open, options.recent),
    [text, options],
  );
  const closed = useMemo(
    () => (text.trim() ? rankAccounts(text, options.closed).slice(0, 3) : []),
    [text, options],
  );
  const active = open[highlight];
  const shown = focused && open.length + closed.length > 0;
  const optionId = (i: number) => `${id}-option-${String(i)}`;

  useEffect(() => {
    if (active) {
      document
        .getElementById(optionId(highlight))
        ?.scrollIntoView({ block: "nearest" });
    }
  });

  const choose = (name: string) => {
    const input = inputRef.current;
    if (input) input.value = name;
    setTyped(name);
    onValueChange?.(name);
  };

  return (
    <>
      <input
        {...props}
        ref={inputRef}
        role="combobox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={
          active && shown ? optionId(highlight) : undefined
        }
        autoComplete="off"
        {...(value === undefined ? { defaultValue } : { value })}
        style={{ ...style, anchorName: anchor }}
        onChange={(e) => {
          setTyped(e.target.value);
          setHighlight(e.target.value.trim() ? 0 : -1);
          onValueChange?.(e.target.value);
        }}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step && open.length) {
            e.preventDefault();
            setHighlight((h) => (h + step + open.length) % open.length);
          } else if (
            (e.key === "Enter" || e.key === "Tab") &&
            shown &&
            active
          ) {
            choose(active.name);
          }
          onKeyDown?.(e);
        }}
      />
      {shown && (
        <ul
          id={`${id}-list`}
          role="listbox"
          popover="manual"
          ref={(list) => {
            if (list && !list.matches(":popover-open")) list.showPopover();
          }}
          className={styles.picker}
          style={{ positionAnchor: anchor }}
          // Keep the focus in the input while clicking an option.
          onMouseDown={(e) => {
            e.preventDefault();
          }}
        >
          {open.map((match, i) => (
            <li
              key={match.name}
              id={optionId(i)}
              role="option"
              aria-selected={i === highlight}
              onMouseEnter={() => {
                setHighlight(i);
              }}
              onClick={() => {
                choose(match.name);
                if (inputRef.current) onPick?.(inputRef.current);
              }}
            >
              <Highlighted match={match} />
            </li>
          ))}
          {closed.map((match) => (
            <li
              key={match.name}
              role="option"
              aria-selected={false}
              aria-disabled
            >
              <Highlighted match={match} />
              <span className={styles.closedTag}>closed on this date</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The account name with the matched letters marked. */
function Highlighted({ match: { name, positions } }: { match: Match }) {
  const hit = new Set(positions);
  const parts: ReactNode[] = [];
  for (let i = 0; i < name.length;) {
    let j = i;
    while (j < name.length && hit.has(j) === hit.has(i)) j++;
    const part = name.slice(i, j);
    parts.push(hit.has(i) ? <mark key={i}>{part}</mark> : part);
    i = j;
  }
  return <>{parts}</>;
}
