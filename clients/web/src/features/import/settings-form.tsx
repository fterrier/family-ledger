import { useMemo } from "react";
import {
  DialogLine,
  InputLine,
  LabelLine,
  LineAction,
} from "../../components/dialog-lines";
import { Picker, type PickerOptions } from "../../components/picker";
import type { Account } from "../../lib/ledger";
import styles from "./import.module.css";
import {
  type MapLine,
  type Setting,
  type Values,
  withBlankLine,
} from "./settings";

/** An importer's settings as dialog lines, one per setting (a mapping
 * takes a line per entry), each with its schema's description. */
export function SettingsForm({
  settings,
  values,
  accounts,
  unset = false,
  onChange,
}: {
  settings: readonly Setting[];
  values: Values;
  accounts: readonly Account[];
  /** A setting may be left unset, to its default: a switch is then a
   * choice of the default, true or false. */
  unset?: boolean | undefined;
  onChange: (patch: Values) => void;
}) {
  const options = useMemo<PickerOptions>(
    () => ({ open: accounts.map((a) => a.account_name), closed: [] }),
    [accounts],
  );
  return (
    <>
      {settings.map((s) => (
        <SettingLines
          key={s.key}
          setting={s}
          value={values[s.key]}
          options={options}
          unset={unset}
          onChange={(value) => {
            onChange({ [s.key]: value });
          }}
        />
      ))}
    </>
  );
}

function SettingLines({
  setting: s,
  value,
  options,
  unset,
  onChange,
}: {
  setting: Setting;
  value: Values[string] | undefined;
  options: PickerOptions;
  unset: boolean;
  onChange: (value: Values[string]) => void;
}) {
  const typed = typeof value === "string" ? value : "";
  switch (s.kind) {
    case "map":
      return (
        <MapLines
          label={s.label}
          note={s.description}
          lines={Array.isArray(value) ? value : withBlankLine([])}
          options={s.accounts ? options : null}
          onChange={onChange}
        />
      );
    case "switch":
      if (unset) {
        return (
          <Choice
            setting={s}
            choices={["true", "false"]}
            value={typeof value === "boolean" ? String(value) : ""}
            unset
            onChange={(chosen) => {
              onChange(chosen ? chosen === "true" : "");
            }}
          />
        );
      }
      return (
        <LabelLine label={s.label} note={s.description}>
          <input
            type="checkbox"
            className={styles.switch}
            aria-label={s.label}
            checked={value === true}
            onChange={(e) => {
              onChange(e.target.checked);
            }}
          />
        </LabelLine>
      );
    case "choice":
      return (
        <Choice
          setting={s}
          choices={s.choices}
          value={typed}
          unset={unset}
          onChange={onChange}
        />
      );
    case "account":
      return (
        <LabelLine label={s.label} note={s.description}>
          <Picker
            suggestOnFocus={false}
            aria-label={s.label}
            placeholder="Account"
            className={styles.wide}
            options={options}
            value={typed}
            onValueChange={onChange}
          />
        </LabelLine>
      );
    case "text":
      return (
        <InputLine
          label={s.label}
          note={s.description}
          type={s.date ? "date" : "text"}
          value={typed}
          onChange={onChange}
        />
      );
  }
}

/** A choice, with "Use default" first when the setting may be unset (or
 * an empty one when the value is none of the choices). */
function Choice({
  setting: s,
  choices,
  value,
  unset,
  onChange,
}: {
  setting: Setting;
  choices: readonly string[];
  value: string;
  unset: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <LabelLine label={s.label} note={s.description}>
      <select
        aria-label={s.label}
        className={styles.choice}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      >
        {unset ? (
          <option value="">Use default</option>
        ) : (
          !choices.includes(value) && <option value={value} />
        )}
        {choices.map((choice) => (
          <option key={choice}>{choice}</option>
        ))}
      </select>
    </LabelLine>
  );
}

/** A mapping, a line per entry (its key, then its value) and a blank line
 * to add one; a line is removed from its Remove. */
function MapLines({
  label,
  note,
  lines: entries,
  options,
  onChange,
}: {
  label: string;
  note: string | null;
  lines: MapLine[];
  /** For a mapping to accounts: the accounts to pick from. */
  options: PickerOptions | null;
  onChange: (lines: MapLine[]) => void;
}) {
  const update = (next: MapLine[]) => {
    onChange(withBlankLine(next));
  };
  const blank = entries.length - 1;
  return (
    <>
      <LabelLine label={label} note={note}>
        {null}
      </LabelLine>
      {entries.map((line, i) => {
        const n = `${label} ${String(i + 1)}`;
        const isBlank = i === blank;
        const set = (patch: Partial<MapLine>) => {
          update(entries.map((l, j) => (j === i ? { ...l, ...patch } : l)));
        };
        return (
          <DialogLine key={line.id}>
            <input
              aria-label={isBlank ? `${label}: add a key` : `${n} key`}
              placeholder={isBlank ? "Add…" : "Key"}
              value={line.key}
              onChange={(e) => {
                set({ key: e.target.value });
              }}
            />
            {isBlank && !line.value ? (
              <span className={styles.value} />
            ) : options ? (
              <Picker
                suggestOnFocus={false}
                aria-label={n}
                placeholder="Account"
                className={styles.value}
                options={options}
                value={line.value}
                onValueChange={(value) => {
                  set({ value });
                }}
              />
            ) : (
              <input
                aria-label={n}
                placeholder="Value"
                className={styles.value}
                value={line.value}
                onChange={(e) => {
                  set({ value: e.target.value });
                }}
              />
            )}
            <span>
              {!isBlank && (
                <LineAction
                  label={`Remove ${n}`}
                  onClick={() => {
                    update(entries.filter((_, j) => j !== i));
                  }}
                >
                  Remove
                </LineAction>
              )}
            </span>
          </DialogLine>
        );
      })}
    </>
  );
}
