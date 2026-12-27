/**
 * The settings of a service as a list to change them from: what each one has,
 * its own or what `[default]` gives it, and the change in the file that gives
 * it another value or takes it out of the service. The list speaks as the file
 * does: what is written is `start = "manual"`, on a line of the service.
 */

import {
  type Entry,
  type Value,
  lineOf,
  literal,
  quote,
  scalar,
  stringLiteral,
} from "../toml/scan.ts";
import { addSetting, pairInside, variablesOf } from "./edit.ts";
import type { Edit } from "./format.ts";
import {
  type RbmFile,
  type Scope,
  type Service,
  defaultScopes,
  leavesOf,
  scopesOf,
  setting,
  stringsOf,
} from "./file.ts";
import { type Setting, SERVICE, isUnitName } from "./schema.ts";

/**
 * The settings of a service as the list shows them, in groups under a
 * heading. Every setting a service takes has its place; `options` alone is
 * left out, as its keys are systemd's and not rbm's.
 */
export const GROUPS: { heading: string; names: string[] }[] = [
  {
    heading: "The service",
    names: ["command", "description", "name"],
  },
  {
    heading: "How it starts and stops",
    names: ["start", "stop", "enable", "requires", "restart", "restart_sec"],
  },
  {
    heading: "Where it runs",
    names: ["user", "group", "home", "source_scripts", "environment"],
  },
];

export interface Row {
  setting: Setting;
  /** The heading of its group, on the first row of it; null on the others. */
  heading: string | null;
  /** What the service says itself, as it is typed; null where it says nothing. */
  own: string | null;
  /** What `[default]` gives it, as it is typed; null where that says nothing. */
  inherited: string | null;
}

/** What a value says, as it goes into a box to be changed: a list as its items, with commas. */
function typedOf(
  field: Setting,
  value: Value | null | undefined,
): string | null {
  if (!value) return null;
  if (field.type === "list" && value.kind === "array")
    return stringsOf(value).join(", ");
  return scalar(value) ?? value.raw;
}

/** The variables of an environment on one line, `KEY = value`, with commas. */
function said(variables: Map<string, string>): string | null {
  const lines = [...variables].map(([name, value]) => `${name} = ${value}`);
  return lines.length > 0 ? lines.join(", ") : null;
}

/** What a service has for a setting: its own, and what `[default]` gives it. */
export function keptOf(
  file: RbmFile,
  service: Service,
  field: Setting,
): Pick<Row, "own" | "inherited"> {
  if (field.name === "environment")
    return {
      own: said(variablesOf(scopesOf(service))),
      inherited: said(variablesOf(defaultScopes(file))),
    };
  return {
    own: typedOf(
      field,
      setting(leavesOf(service.scope.entries), field.name)?.value,
    ),
    inherited: typedOf(
      field,
      setting(leavesOf(file.defaults?.entries ?? []), field.name)?.value,
    ),
  };
}

/** The settings of a service, each with what it has, in the order of the list. */
export function rowsOf(file: RbmFile, service: Service): Row[] {
  const rows: Row[] = [];
  for (const { heading, names } of GROUPS)
    for (const [index, name] of names.entries()) {
      const field = SERVICE.find((one) => one.name === name);
      if (!field) throw new Error(`\`${name}\` is not a setting of a service`);
      rows.push({
        setting: field,
        heading: index === 0 ? heading : null,
        ...keptOf(file, service, field),
      });
    }
  return rows;
}

/** What a setting has where neither the service nor `[default]` says, in a word; `not set` where nothing. */
export function fallbackOf(field: Setting): string {
  return field.fallback?.replaceAll("`", "") ?? "not set";
}

export interface Choice {
  value: string;
  detail: string;
}

/** What a setting takes where that is a handful of words, with what each means. */
const CHOICES: Record<string, Choice[]> = {
  start: [
    {
      value: "auto",
      detail:
        "Started by `rbm apply` and by the commands that name no service; on boot where `enable` says so",
    },
    { value: "manual", detail: "Started only when named, and not on boot" },
  ],
  stop: [
    {
      value: "auto",
      detail:
        "Stopped by `rbm stop`, by the commands that name no service, and by `apply` unless its unit file changed",
    },
    {
      value: "manual",
      detail:
        "Stopped, disabled or removed only when named; left running by `apply` unless its unit file changed",
    },
  ],
  enable: [
    { value: "true", detail: "Started on boot, unless `start` is `manual`" },
    { value: "false", detail: "Not started on boot" },
  ],
  restart: [
    { value: "always", detail: "Started again however it ends" },
    {
      value: "on-failure",
      detail:
        "Started again when it exits with an error; what rbm takes by default",
    },
    {
      value: "on-abort",
      detail: "Started again when a signal ends it that nothing caught",
    },
    { value: "no", detail: "Not started again" },
  ],
};

/** The values a setting is picked from; none where one is typed. */
export function choicesOf(field: Setting): Choice[] {
  return CHOICES[field.name] ?? [];
}

/** What was typed for a setting, as TOML writes it. Null where nothing was: the setting is taken out of the service then. */
export function written(field: Setting, typed: string): string | null {
  const text = typed.trim();
  switch (field.type) {
    case "string":
    case "path":
      return text === "" ? null : stringLiteral(text);
    case "variable":
      return text === "" ? null : literal(text);
    case "list": {
      const items = text
        .split(",")
        .map((one) => one.trim())
        .filter((one) => one !== "");
      return items.length === 0 ? null : `[${items.map(quote).join(", ")}]`;
    }
    case "policy":
    case "restart":
      return text === "" ? null : quote(text);
    case "boolean":
      return text === "" ? null : text;
  }
  return null;
}

/** Why what was typed cannot be the value of a setting; undefined where it can. What rbm refuses beyond this, the diagnostics of the file say. */
export function refusalOf(field: Setting, typed: string): string | undefined {
  const text = typed.trim();
  if (field.name === "name" && !isUnitName(text))
    return "Letters, digits, `.`, `_`, `@` and `-`, starting with a letter or a digit";
  if (field.name === "command" && text === "")
    return "The command must not be empty";
  return undefined;
}

/** The change that takes `entry` out of its scope: the line of a table, or the pair of an inline table with its comma. */
function out(file: RbmFile, scope: Scope, entry: Entry): Edit {
  if (!scope.inline) {
    const doc = file.doc;
    const after = doc.lineStarts[lineOf(doc, entry.lineEnd) + 1];
    // The last line of a file that has no line break at its end: the line alone goes.
    return after === undefined
      ? { span: { start: entry.lineStart, end: entry.lineEnd }, text: "" }
      : { span: { start: entry.lineStart, end: after }, text: "" };
  }
  const pairs = scope.entries;
  const at = pairs.indexOf(entry);
  const next = pairs[at + 1];
  // With a pair behind it, the comma and the blank space up to that go with it; else those in front do.
  if (next) return { span: { start: entry.start, end: next.start }, text: "" };
  const previous = pairs[at - 1];
  return previous
    ? { span: { start: previous.end, end: entry.end }, text: "" }
    : { span: { start: entry.start, end: entry.end }, text: "" };
}

/**
 * The change that gives the setting `name` of a service `text`, as TOML
 * writes it: where the setting is written, else on a line of its own. Null
 * takes the setting out of the service. Nothing where there is nothing to do.
 */
export function change(
  file: RbmFile,
  service: Service,
  name: string,
  text: string | null,
): Edit[] {
  const scope = service.scope;
  const leaf = setting(leavesOf(scope.entries), name);
  if (text === null) return leaf?.entry ? [out(file, scope, leaf.entry)] : [];
  if (leaf?.value)
    return [{ span: { start: leaf.value.start, end: leaf.value.end }, text }];
  const line = `${name} = ${text}`;
  return scope.inline && scope.value
    ? [pairInside(file.text, scope.value, line)]
    : [addSetting(scope, line)];
}
