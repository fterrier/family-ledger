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
  /** Show the suggestions as soon as the box has focus (default), or only
   * once something is typed or ↓/↑ pressed. */
  suggestOnFocus?: boolean;
};

/** An account input with a fuzzy-matching list of suggestions. Typing only
 * suggests; arrows or a click put a suggestion in the box. Whatever is in
 * the box is the value: nothing is ever picked for the user. */
export function AccountPicker({
  options,
  value,
  defaultValue,
  onValueChange,
  onPick,
  suggestOnFocus = true,
  onKeyDown,
  onFocus,
  onBlur,
  style,
  ...props
}: Props) {
  const id = useId().replace(/[^\w-]/g, "");
  const anchor = `--picker-${id}`;
  const inputRef = useRef<HTMLInputElement>(null);
  // What was typed, which the list follows (the box may hold a suggestion).
  const [query, setQuery] = useState(() => String(value ?? defaultValue ?? ""));
  const [focused, setFocused] = useState(false);
  // Closed by a click on a suggestion, until the next keystroke.
  const [picked, setPicked] = useState(false);
  // Something typed (or arrowed) since the box got focus.
  const [typed, setTyped] = useState(false);
  const [highlight, setHighlight] = useState(-1);

  const open = useMemo(
    () => rankAccounts(query, options.open, options.recent),
    [query, options],
  );
  const closed = useMemo(
    () => (query.trim() ? rankAccounts(query, options.closed).slice(0, 3) : []),
    [query, options],
  );
  const active = open[highlight];
  const shown =
    focused &&
    !picked &&
    (suggestOnFocus || typed) &&
    open.length + closed.length > 0;
  const optionId = (i: number) => `${id}-option-${String(i)}`;

  useEffect(() => {
    if (active) {
      document
        .getElementById(optionId(highlight))
        ?.scrollIntoView({ block: "nearest" });
    }
  });

  /** Puts an account in the box. */
  const fill = (name: string) => {
    const input = inputRef.current;
    if (input) input.value = name;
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
          setPicked(false);
          setTyped(true);
          setQuery(e.target.value);
          setHighlight(-1);
          onValueChange?.(e.target.value);
        }}
        onFocus={(e) => {
          setQuery(e.currentTarget.value);
          setHighlight(-1);
          setFocused(true);
          setTyped(false);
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
            setTyped(true);
            setPicked(false);
            // From no highlight, ↓ goes to the first and ↑ to the last.
            const next =
              (Math.max(highlight, step > 0 ? -1 : 0) + step + open.length) %
              open.length;
            setHighlight(next);
            fill(open[next]?.name ?? "");
            return;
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
              onClick={() => {
                fill(match.name);
                setPicked(true);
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
