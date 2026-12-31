/* An importer's settings, as its JSON schema declares them, and their values
 * as the settings form edits them. */
import { type Account, findAccount } from "../../lib/ledger";
import { humanize } from "../../lib/format";

/** A line of a mapping (an IBAN to an account); the last one is blank, to
 * add one. `id` keeps each line's field as the lines change. */
export type MapLine = { id: number; key: string; value: string };

/** A setting's value in the form: accounts by name, as typed; empty (a
 * switch too: "") when not set. */
export type Value = string | boolean | MapLine[];
export type Values = Record<string, Value>;

export type Setting = {
  key: string;
  label: string;
  description: string | null;
  required: boolean;
} & (
  | { kind: "text"; date: boolean; fallback: string }
  | { kind: "choice"; choices: string[]; fallback: string }
  | { kind: "switch"; fallback: boolean }
  | { kind: "account"; fallback: string }
  | { kind: "map"; accounts: boolean; fallback: Record<string, string> }
);

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const strings = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(record(value)).flatMap(([k, v]) =>
      typeof v === "string" ? [[k, v]] : [],
    ),
  );
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The settings the schema declares, in its order. The `fallback` is the
 * schema's default, or empty. */
export function settingsOf(schema: Record<string, unknown>): Setting[] {
  const required = Array.isArray(schema.required) ? schema.required : [];
  return Object.entries(record(schema.properties)).map(([key, raw]) => {
    const p = record(raw);
    const base = {
      key,
      label: text(p.title) || humanize(key),
      description: text(p.description) || null,
      required: required.includes(key),
    };
    if (p.type === "boolean") {
      return { ...base, kind: "switch", fallback: p.default === true };
    }
    if (p.type === "object") {
      const values = record(p.additionalProperties);
      return {
        ...base,
        kind: "map",
        accounts: values["x-resource-type"] === "account",
        fallback: strings(p.default),
      };
    }
    if (Array.isArray(p.enum)) {
      return {
        ...base,
        kind: "choice",
        choices: p.enum.filter((c): c is string => typeof c === "string"),
        fallback: text(p.default),
      };
    }
    if (p["x-resource-type"] === "account") {
      return { ...base, kind: "account", fallback: text(p.default) };
    }
    return {
      ...base,
      kind: "text",
      date: p.format === "date",
      fallback: text(p.default),
    };
  });
}

let nextLine = 0;
const isBlank = (line: MapLine) => !line.key && !line.value;

/** The lines without the empty ones, then the blank one to add a mapping
 * (the last line stays while it is being typed in). */
export function withBlankLine(lines: MapLine[]): MapLine[] {
  const kept = lines.filter((l, i) => !isBlank(l) || i === lines.length - 1);
  const last = kept.at(-1);
  return last && isBlank(last)
    ? kept
    : [...kept, { id: nextLine++, key: "", value: "" }];
}

/** A mapping's entries as lines. */
const mapLines = (entries: [string, string][]): MapLine[] =>
  withBlankLine(
    entries.map(([key, value]) => ({ id: nextLine++, key, value })),
  );

/** The settings' values for the form: the stored config, else (with
 * `defaults`, for a run) the schema's default, else empty; accounts shown
 * by name. */
export function formValues(
  settings: readonly Setting[],
  config: Record<string, unknown>,
  accounts: readonly Account[],
  defaults: boolean,
): Values {
  const nameOf = (resource: string) =>
    accounts.find((a) => a.name === resource)?.account_name ?? resource;
  return Object.fromEntries(
    settings.map((s): [string, Value] => {
      const stored = config[s.key];
      switch (s.kind) {
        case "switch":
          return [
            s.key,
            typeof stored === "boolean" ? stored : defaults ? s.fallback : "",
          ];
        case "map":
          return [
            s.key,
            mapLines(
              Object.entries(
                stored !== undefined
                  ? strings(stored)
                  : defaults
                    ? s.fallback
                    : {},
              ).map(([k, v]): [string, string] => [
                k,
                s.accounts ? nameOf(v) : v,
              ]),
            ),
          ];
        case "account":
          return [s.key, nameOf(text(stored) || (defaults ? s.fallback : ""))];
        default:
          return [s.key, text(stored) || (defaults ? s.fallback : "")];
      }
    }),
  );
}

/** The config the values make: the settings set (an empty one is left to
 * its default), accounts by resource name, mappings as objects of their
 * complete lines. Throws for an account that does not exist. */
export function toConfig(
  settings: readonly Setting[],
  values: Values,
  accounts: readonly Account[],
): Record<string, unknown> {
  const resource = (name: string) => {
    const account = findAccount(accounts, name);
    if (account instanceof Error) throw account;
    return account.name;
  };
  return Object.fromEntries(
    settings.flatMap((s): [string, unknown][] => {
      const value = values[s.key];
      if (s.kind === "map") {
        const lines = (Array.isArray(value) ? value : []).filter(
          (l) => l.key.trim() && l.value.trim(),
        );
        return lines.length > 0
          ? [
              [
                s.key,
                Object.fromEntries(
                  lines.map((l) => [
                    l.key.trim(),
                    s.accounts ? resource(l.value) : l.value.trim(),
                  ]),
                ),
              ],
            ]
          : [];
      }
      if (typeof value === "boolean") return [[s.key, value]];
      const typed = typeof value === "string" ? value.trim() : "";
      if (!typed) return [];
      return [[s.key, s.kind === "account" ? resource(typed) : typed]];
    }),
  );
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The settings whose values differ from `base`'s. */
export const changed = (
  settings: readonly Setting[],
  values: Values,
  base: Values,
) => settings.filter((s) => !same(values[s.key], base[s.key]));

/** Whether a setting has a value: a switch has one either way; a map once
 * it has a whole line. */
function filled(setting: Setting, value: Value | undefined) {
  if (setting.kind === "map") {
    return (
      Array.isArray(value) && value.some((l) => l.key.trim() && l.value.trim())
    );
  }
  if (typeof value === "boolean") return true;
  return typeof value === "string" && value.trim() !== "";
}

/** Whether every required setting has a value. */
export const complete = (settings: readonly Setting[], values: Values) =>
  settings.every((s) => !s.required || filled(s, values[s.key]));
