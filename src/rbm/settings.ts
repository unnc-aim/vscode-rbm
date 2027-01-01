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
import { addSetting, lineAfter, pairInside, variablesOf } from "./edit.ts";
import type { Edit } from "./format.ts";
import {
  type RbmFile,
  type Scope,
  type Service,
  defaultScopes,
  leavesOf,
  scopeOfInline,
  scopesOf,
  setting,
  stringsOf,
} from "./file.ts";
import { commandOf, secondsOf, TAKES } from "./check.ts";
import { DAY, type Setting, SERVICE, isUnitName } from "./schema.ts";

/**
 * The settings of a service as the list shows them, in groups under a
 * heading. Every setting a service takes has its place; `options` and `unit`
 * alone are left out, as their keys are systemd's and not rbm's.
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
  {
    heading: "What makes it healthy",
    names: ["healthcheck"],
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
  if (field.name === "healthcheck")
    // The list says the command of the check, as it is written.
    return {
      own:
        service.leaves.find(
          (leaf) =>
            leaf.path.length === 2 &&
            leaf.path[0] === "healthcheck" &&
            leaf.path[1] === "test",
        )?.value?.raw ?? null,
      inherited: null,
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
    case "duration":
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
    case "integer":
      return text === "" ? null : text;
    case "test":
      return testText(
        text.split(" ")[0] ?? "",
        text.slice(text.indexOf(" ") + 1),
      );
  }
  return null;
}

/** The words of a `test` as they were typed: the command, then what it takes. `CMD` takes a program and its arguments, as many words as were typed. Null where nothing was. */
function testWords(command: string, taken: string): string[] | null {
  const text = taken.trim();
  if (text === "") return null;
  const words =
    command === "CMD"
      ? (text.match(/"[^"]*"|\S+/g) ?? []).map((word) =>
          word.replaceAll('"', ""),
        )
      : [text];
  return [command, ...words];
}

/** The words of a `test` as TOML writes them: the command, then what it takes, a port bare. Null where nothing was typed. */
export function testText(command: string, taken: string): string | null {
  const words = testWords(command, taken);
  if (!words) return null;
  const bare = (word: string): string =>
    /^\d+$/.test(word) ? word : quote(word);
  return `[${words.map(bare).join(", ")}]`;
}

/** What a `test` says, as it goes into a box to be changed: the command, and what it takes with its words joined by blanks. */
export function testSaid(list: string[]): [string, string] {
  const [command = "", ...rest] = list;
  return [command, rest.join(" ")];
}

/** Why what was typed cannot be the value of a setting; undefined where it can. What rbm refuses beyond this, the diagnostics of the file say. */
export function refusalOf(field: Setting, typed: string): string | undefined {
  const text = typed.trim();
  if (field.name === "name" && !isUnitName(text))
    return "Letters, digits, `.`, `_`, `@` and `-`, starting with a letter or a digit";
  if (field.name === "command" && text === "")
    return "The command must not be empty";
  const { least, most } = field.bounds ?? {};
  if (field.type === "integer" && text !== "") {
    if (!/^\+?\d+$/.test(text)) return "A whole number";
    const number = Number(text);
    if (least !== undefined && number < least) return `At least ${least}`;
    if (most !== undefined && number > most) return `At most ${most}`;
  }
  if (field.type === "duration" && text !== "") {
    const seconds = secondsOf(text);
    if (seconds === null) return "A duration, as `30s`, `5m`, `1m30s` or `2h`";
    if (seconds > DAY) return "At most `24h`";
    if (least !== undefined && seconds < least) return `At least \`${least}s\``;
  }
  return undefined;
}

/** Why the words typed for a `test` cannot be its command, in the words of rbm; undefined where they can. */
export function testRefusal(
  command: string,
  taken: string,
): string | undefined {
  const words = testWords(command, taken);
  if (!words) return TAKES;
  const none = { start: 0, end: 0 };
  const fault = commandOf(
    words.map((text, i) => ({
      text,
      span: none,
      number: i > 0 && /^\d+$/.test(text),
    })),
  );
  return fault?.message;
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

/** The change that takes the whole health check out of a service: its lines with a dot, its inline table, or its table with its header. */
function checkOut(file: RbmFile, service: Service): Edit[] {
  const edits: Edit[] = [];
  const table = service.extra.find(
    (scope) => scope.name === "services.healthcheck",
  );
  if (table?.header) {
    const { doc } = file;
    const line = doc.lineStarts[lineOf(doc, table.header.start)];
    // The blank line over the header goes with it.
    const above = line > 0 ? doc.lineStarts[lineOf(doc, line - 1)] : line;
    const blank = line > 0 && file.text.slice(above, line).trim() === "";
    const after = doc.lineStarts[lineOf(doc, table.end) + 1] ?? table.end;
    edits.push({ span: { start: blank ? above : line, end: after }, text: "" });
  }
  for (const entry of service.scope.entries)
    if (entry.parts[0]?.name === "healthcheck")
      edits.push(out(file, service.scope, entry));
  return edits;
}

/**
 * The change that gives the setting `name` of a service `text`, as TOML
 * writes it: where the setting is written, else on a line of its own. A name
 * with a dot, `healthcheck.interval`, is a key of a table of the service. Null
 * takes the setting out of the service, and a whole table for its name alone.
 * Nothing where there is nothing to do.
 */
export function change(
  file: RbmFile,
  service: Service,
  name: string,
  text: string | null,
): Edit[] {
  const [table, key] = name.split(".");
  if (key !== undefined) return under(file, service, table, key, text);
  if (name === "healthcheck" && text === null) return checkOut(file, service);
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

/** The change that gives the key `key` of the table `table` of a service `text`: where the key is written, else on a line of its own, in the style the file writes the table in. */
function under(
  file: RbmFile,
  service: Service,
  table: string,
  key: string,
  text: string | null,
): Edit[] {
  const scopes = [
    service.scope,
    ...service.extra.filter((scope) => scope.name === `services.${table}`),
  ];
  const inlineOf = (scope: Scope): Value | undefined =>
    leavesOf(scope.entries, scope.above).find(
      (leaf) => leaf.path.length === 1 && leaf.path[0] === table && leaf.value,
    )?.value ?? undefined;
  for (const scope of scopes) {
    const leaves = leavesOf(scope.entries, scope.above);
    const leaf = leaves.find(
      (one) =>
        one.path.length === 2 &&
        one.path[0] === table &&
        one.path[1] === key &&
        one.value,
    );
    if (!leaf?.entry || !leaf.value) continue;
    if (text !== null)
      return [{ span: { start: leaf.value.start, end: leaf.value.end }, text }];
    // A pair of an inline table goes with its comma; a line as a line.
    const own = inlineOf(scope);
    return [
      own?.kind === "inline-table"
        ? out(file, scopeOfInline(own, table), leaf.entry)
        : out(file, scope, leaf.entry),
    ];
  }
  if (text === null) return [];
  const [scope, header] = scopes;
  // In an inline table that is there, a pair; in a service written as one, a table of its own.
  const own = inlineOf(scope);
  if (own?.kind === "inline-table")
    return [pairInside(file.text, own, `${key} = ${text}`)];
  if (scope.inline && scope.value)
    return [
      pairInside(file.text, scope.value, `${table} = { ${key} = ${text} }`),
    ];
  // A table of the service with a header: a line in it.
  if (header) return [addSetting(header, `${key} = ${text}`)];
  // After the last line the file writes the table with a dot on, else at the end of the service.
  const dotted = scope.entries.filter(
    (entry) => entry.parts[0]?.name === table,
  );
  const last = dotted[dotted.length - 1];
  return last
    ? [lineAfter(scope, last.lineEnd, `${table}.${key} = ${text}`)]
    : [addSetting(scope, `${table}.${key} = ${text}`)];
}
