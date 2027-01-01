/**
 * What rbm refuses a file by, said in its words, all of it at once where rbm
 * stops at the first. A mistake of TOML itself comes from the parser; then
 * come the rules of rbm: a setting no table takes, one of the wrong kind, a
 * service without a name, a name that is not one for a unit.
 */

import { ParseError, parseTOML } from "toml-eslint-parser";
import { type Entry, type Span, type Value, scalar } from "../toml/scan.ts";
import {
  type Leaf,
  type RbmFile,
  type Service,
  at,
  read,
  setting,
  stringsOf,
  under,
} from "./file.ts";
import {
  type Setting,
  COMMANDS,
  DAY,
  ROOT,
  SERVICE,
  TAKES_DURATION,
  extensionOf,
  fieldsAt,
  isBelow,
  isSettingName,
  isUnitKey,
  isUnitName,
  isVariableName,
  unitFileName,
} from "./schema.ts";

export interface Finding {
  span: Span;
  message: string;
  severity: "error" | "warning";
}

/** `Restart=` as systemd takes it. */
const RESTARTS = [
  "no",
  "always",
  "on-success",
  "on-failure",
  "on-abnormal",
  "on-watchdog",
  "on-abort",
];

/** The restart policies launchd knows. */
const LAUNCHD_RESTARTS = ["always", "on-failure", "never", "no"];

/** The keys of a `healthcheck` that take a duration, and the least each takes. */
const DURATIONS: [string, number][] = [
  ["interval", 1],
  ["timeout", 1],
  ["start_period", 0],
];

/** What `test` takes. */
export const TAKES =
  '`test` takes a list of words, as `["CMD", "curl", "-f", "http://localhost"]`';
/** How a duration that is none is said to be wrong, as rbm says it. */
const A_DURATION = "a duration is `30s`, `5m`, `1m30s` or `2h`";

/** The most a `u32` is, as the reader of TOML takes a whole number. */
const MOST_U32 = 4294967295;

/** A TOML integer as the reader of rbm keeps it: by its radix, with its underscores out. */
export function integerOf(value: Value): number {
  // The number as it is, not as it is written: `0x10` is refused as `16`.
  const digits = value.raw.replace(/_/g, "");
  const marked = digits.replace(/^[+-]/, "");
  // A number in another radix is read by its digits alone; the decimal one keeps its sign.
  const radix = /^0x/.test(marked)
    ? 16
    : /^0o/.test(marked)
      ? 8
      : /^0b/.test(marked)
        ? 2
        : 10;
  const magnitude =
    radix === 10
      ? Math.abs(parseInt(digits, 10))
      : parseInt(marked.replace(/^0[box]/, ""), radix);
  return digits.startsWith("-") ? -magnitude : magnitude;
}

/** What a value is, as the reader of rbm names it when it refuses one. */
export function describe(value: Value | null): string {
  if (!value) return "map";
  switch (value.kind) {
    case "string":
      return `string "${(value.text ?? "").replace(/\n/g, "\\n")}"`;
    case "float":
      // Rust writes the not-a-number of a float in capitals.
      return `floating point \`${
        /^[+-]?nan$/.test(value.raw) ? "NaN" : value.raw
      }\``;
    case "boolean":
      return `boolean \`${value.raw}\``;
    case "datetime":
      return "map";
    case "array":
      return "sequence";
    case "inline-table":
      return "map";
    case "integer":
      return `integer \`${integerOf(value)}\``;
    default:
      return `integer \`${value.raw}\``;
  }
}

/** What a duration as written comes to in seconds, or null where it is none: `30s`, `5m`, `1m30s` or `2h`. More than the reader holds is a day and a second. */
export function secondsOf(text: string): number | null {
  if (text === "") return 0;
  const scales: Record<string, number> = { h: 3600, m: 60, s: 1 };
  let total = 0;
  let read = 0;
  for (const part of text.matchAll(/(\d+)([a-z]+)/g)) {
    read += part[0].length;
    const scale = scales[part[2]];
    if (scale === undefined) return null;
    total += Number(part[1]) * scale;
  }
  if (read !== text.length) return null;
  return Number.isSafeInteger(total) ? total : DAY + 1;
}

/** A number of seconds as a duration is written: `24h`, `1s`. */
export function written(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = seconds % 60;
  if (minutes === 0 && rest === 0 && hours > 0) return `${hours}h`;
  if (rest === 0) return `${minutes}m`;
  if (minutes > 0) return `${minutes}m${rest}s`;
  return `${rest}s`;
}

/** Whether a word is a number the reader takes for a whole number: digits, with a leading `+`. */
function isWhole(text: string): boolean {
  return /^\+?\d+$/.test(text);
}

/** What `PORT` takes, as rbm reads it: a number, or `HOST:PORT`. The message where it is not one. */
function portOf(text: string): string | null {
  const colon = text.lastIndexOf(":");
  const port = (number: string): boolean =>
    isWhole(number) && Number(number) > 0 && Number(number) <= 65535;
  if (colon === -1) return port(text) ? null : `\`${text}\` is no port`;
  // An address in brackets is IPv6, as `[::1]:8765`.
  const host = text.slice(0, colon).replace(/^\[+/, "").replace(/\]+$/, "");
  if (host === "") return `\`${text}\` names no host: HOST:PORT`;
  return port(text.slice(colon + 1)) ? null : `\`${text}\` is no port`;
}

/** A word of `test`, and where it is written. */
interface Token {
  text: string;
  span: Span;
  /** A number in the list, as `["PORT", 8765]`. */
  number: boolean;
}

/** The one command of `test` from its items, as rbm reads it: what is wrong with it, and the item that says it. */
export function commandOf(
  tokens: Token[],
): { span: Span; message: string } | null {
  const [word, ...rest] = tokens;
  if (!word) return null;
  const arity = (message: string): { span: Span; message: string } => ({
    span: word.span,
    message: `\`${word.text}\` takes ${message}`,
  });
  const nothing = (token: Token) => ({
    span: token.span,
    message: `\`${word.text}\` names nothing`,
  });
  const blank = (token: Token): boolean => token.text.trim() === "";
  switch (word.text) {
    case "CMD": {
      if (rest.length === 0)
        return arity(
          'a program and its arguments, as `["CMD", "curl", "-f", "http://localhost"]`',
        );
      // The words a shell joins commands with are an argument to no program.
      const join = rest.find(
        (token) => token.text === "&&" || token.text === "||",
      );
      return join
        ? {
            span: join.span,
            message:
              `\`${join.text}\` joins commands in a \`CMD-SHELL\` line; ` +
              "`test` takes one command",
          }
        : null;
    }
    case "CMD-SHELL":
      return rest.length === 1 && !blank(rest[0])
        ? null
        : rest.length === 1
          ? nothing(rest[0])
          : arity('one line, as `["CMD-SHELL", "curl -f http://localhost"]`');
    case "LOG":
      return rest.length === 1 && !blank(rest[0])
        ? null
        : rest.length === 1
          ? nothing(rest[0])
          : arity('one line, as `["LOG", "EtherCAT connected"]`');
    case "PORT": {
      const [port] = rest;
      if (!port || rest.length > 1)
        return arity('one port, as `["PORT", 8765]`');
      if (blank(port)) return nothing(port);
      if (port.number)
        return Number(port.text) >= 1 && Number(port.text) <= 65535
          ? null
          : { span: port.span, message: "a port is from 1 to 65535" };
      const why = portOf(port.text);
      return why ? { span: port.span, message: why } : null;
    }
    case "URL": {
      const [address] = rest;
      if (!address || rest.length > 1)
        return arity('one address, as `["URL", "http://localhost:8765/"]`');
      if (blank(address)) return nothing(address);
      // An https address is left to a `CMD` with curl: the reader of TOML has no certificate.
      if (address.text.startsWith("https://"))
        return {
          span: address.span,
          message: "an https address is checked with a `CMD` check and curl",
        };
      if (!address.text.startsWith("http://"))
        return {
          span: address.span,
          message: "`URL` takes an http address, as `http://localhost:8765/`",
        };
      return null;
    }
  }
  if (/^ROS[12]-(NODE|TOPIC|SERVICE|ACTION)$/.test(word.text)) {
    // ROS 1 lists no actions: the command cannot pass, so it is refused.
    if (word.text === "ROS1-ACTION")
      return {
        span: word.span,
        message: "`ROS1-ACTION` is no command: ROS 1 lists no actions",
      };
    if (rest.length === 1) return blank(rest[0]) ? nothing(rest[0]) : null;
    return arity(`a name, as \`["${word.text}", "/joint_states"]\``);
  }
  return {
    span: word.span,
    message: `unknown command \`${word.text}\`, expected one of ${COMMANDS.map((command) => `\`${command}\``).join(", ")}`,
  };
}

/** How the reader lists what a struct takes: `one of `a`, `b` or `c``. */
function expected(names: string[]): string {
  const quoted = names.map((name) => `\`${name}\``);
  if (quoted.length === 1) return quoted[0];
  if (quoted.length === 2) return `${quoted[0]} or ${quoted[1]}`;
  return `one of ${quoted.join(", ")}`;
}

/** What a kind of value is called where the reader of TOML speaks of a table's content. */
const KINDS: Record<string, string> = {
  string: "string",
  integer: "integer",
  float: "float",
  boolean: "boolean",
  datetime: "datetime",
  array: "array",
  "inline-table": "inline table",
};

/** What a setting should be, as a refusal says it. */
function wanted(type: Setting["type"]): string {
  switch (type) {
    case "string":
      return "a string";
    case "path":
      return "path string";
    case "variable":
      return "a string, an integer or a boolean";
    case "boolean":
      return "a boolean";
    case "list":
    case "services":
      return "a sequence";
    case "map":
      return "a map";
    case "policy":
    case "restart":
      return "a string";
    case "integer":
      return "u32";
    case "duration":
      return TAKES_DURATION;
    case "test":
      return TAKES;
  }
}

/** Whether a kind of value is a variable as rbm keeps it. */
function isVariable(kind: string): boolean {
  return kind === "string" || kind === "integer" || kind === "boolean";
}

/** The kind of value a member is: its own, a table when deeper paths stand under it, or nothing. */
function kindOf(own: Leaf | undefined, deep: Leaf[]): string {
  if (!own) return deep.length ? "map" : "missing";
  if (own.table) return own.array ? "array" : "map";
  return own.value?.kind === "inline-table"
    ? "map"
    : (own.value?.kind ?? "missing");
}

/** A refusal, as the others are made. */
function refuse(span: Span, message: string): Finding {
  return { span, message, severity: "error" };
}

/** A policy written as a table, `{ manual = … }`: rbm reads it as a variant that must hold nothing, and nothing in TOML is nothing. `depth` is the length of the paths of its members. */
function policyTable(
  group: Leaf[],
  depth: number,
  value: Value | null,
): Finding[] {
  const members = group.filter((leaf) => leaf.path.length === depth);
  if (members.length !== 1)
    return [
      refuse(
        value ?? members[0].parts[0].span,
        `wanted exactly 1 element, ${members.length === 0 ? "found 0 elements" : "more than 1 element"}`,
      ),
    ];
  const [member] = members;
  const variant = member.path[depth - 1];
  if (variant !== "auto" && variant !== "manual")
    return [
      refuse(
        member.key,
        `unknown variant \`${variant}\`, expected \`auto\` or \`manual\``,
      ),
    ];
  const held = member.value;
  if (held?.kind === "inline-table" && held.pairs.length > 0)
    return [refuse(held, "expected empty table")];
  if (held && held.kind !== "array" && held.kind !== "inline-table")
    return [refuse(held, `expected table, found ${KINDS[held.kind]}`)];
  return [];
}

/** What is wrong with the members under `prefix` of a struct that takes `fields`. `scope` is the struct's own path from the top of the file, for the structs a dotted key reaches; `launchd` when the file is for launchd, whose policies are said by its own refusals. */
function inside(
  leaves: Leaf[],
  prefix: string[],
  scope: string[],
  fields: Setting[],
  launchd: boolean,
): Finding[] {
  const out: Finding[] = [];
  for (const [name, group] of under(leaves, prefix)) {
    const field = fields.find((f) => f.name === name);
    const own = group.find((leaf) => leaf.path.length === prefix.length + 1);
    const first = own ?? group[0];
    const key = first.parts[prefix.length]?.span ?? first.key;
    if (!field) {
      out.push({
        span: key,
        message: `unknown field \`${name}\`, expected ${expected(fields.map((f) => f.name))}`,
        severity: "error",
      });
      continue;
    }
    const kind = kindOf(
      own,
      group.filter((leaf) => leaf.path.length > prefix.length + 1),
    );
    const value = own?.value;
    // A header that stands where a value should is underlined whole, as rbm underlines it.
    const where: Span = value
      ? { start: value.start, end: value.end }
      : own?.table
        ? own.span
        : key;
    const text = own?.value?.text ?? "";
    const scalar =
      field.type === "string" ||
      field.type === "path" ||
      field.type === "restart" ||
      field.type === "duration"
        ? "string"
        : field.type;
    if (scalar === "policy") {
      if (kind === "string") {
        if (text !== "auto" && text !== "manual") {
          out.push({
            span: where,
            message: `unknown variant \`${text}\`, expected \`auto\` or \`manual\``,
            severity: "error",
          });
        }
      } else if (kind !== "map") {
        out.push({
          span: where,
          message: "wanted string or table",
          severity: "error",
        });
      } else {
        out.push(...policyTable(group, prefix.length + 2, own?.value ?? null));
      }
    } else if (scalar === "variable") {
      if (!isVariable(kind)) {
        out.push({
          span: where,
          message: `invalid type: ${describe(own?.value ?? null)}, expected ${wanted(field.type)}`,
          severity: "error",
        });
      }
    } else {
      const wants =
        scalar === "services" || scalar === "list" || scalar === "test"
          ? "array"
          : scalar;
      if (kind !== wants) {
        // A `test` that is no list is said as rbm says it, by what it takes.
        const said =
          field.type === "test"
            ? TAKES
            : `invalid type: ${describe(own?.value ?? null)}, expected ${field.struct ?? wanted(field.type)}`;
        out.push({
          span: where,
          message: said,
          severity: "error",
        });
      } else if (scalar === "list" && own?.value?.kind === "array") {
        for (const item of own.value.items) {
          if (item.kind !== "string") {
            out.push({
              span: item,
              message: `invalid type: ${describe(item)}, expected ${name === "submodules" ? "path string" : "a string"}`,
              severity: "error",
            });
          }
        }
      } else if (scalar === "integer" && own?.value?.kind === "integer") {
        // A whole number as the reader takes it, and then as rbm bounds it.
        const number = integerOf(own.value);
        const { least, most } = field.bounds ?? {};
        if (number < 0 || number > MOST_U32)
          out.push({
            span: where,
            message: `invalid value: integer \`${number}\`, expected u32`,
            severity: "error",
          });
        else if (most !== undefined && number > most)
          out.push({
            span: where,
            message: `\`${name}\` is ${number}, and at most ${most}`,
            severity: "error",
          });
        else if (least !== undefined && number < least)
          out.push({
            span: where,
            message: `\`${name}\` is ${number}, and at least ${least}`,
            severity: "error",
          });
      }
    }
    // What stands in a map of variables or of settings is a variable each: a string, an integer or a boolean.
    if (scalar === "map" && kind === "map" && !field.struct && !field.members) {
      const says = `invalid type: map, expected ${wanted("variable")}`;
      // A variable that is no variable is refused where it stands; what stands under it is not refused again.
      const refused = new Set(
        group
          .filter(
            (leaf) =>
              leaf.path.length === prefix.length + 2 &&
              leaf.value !== null &&
              !isVariable(leaf.value.kind),
          )
          .map((leaf) => leaf.path[prefix.length + 1]),
      );
      const inner = group.filter(
        (leaf) => leaf.path.length > prefix.length + 1,
      );
      for (const leaf of inner) {
        const ownVariable = leaf.path.length === prefix.length + 2;
        if (ownVariable && leaf.value && !isVariable(leaf.value.kind)) {
          out.push({
            span: leaf.value,
            message: `invalid type: ${describe(leaf.value)}, expected ${wanted("variable")}`,
            severity: "error",
          });
        } else if (!ownVariable && !refused.has(leaf.path[prefix.length + 1])) {
          out.push({
            span: leaf.parts[prefix.length + 1].span,
            message: says,
            severity: "error",
          });
        }
      }
    }
    // What stands under a key of the `[Unit]` section is a line, or a list of lines.
    if (field.members === "words" && kind === "map") {
      const takes = "a string or an array of strings";
      for (const leaf of group) {
        if (leaf.path.length !== prefix.length + 2 || !leaf.value) continue;
        if (leaf.value.kind === "string") continue;
        if (leaf.value.kind === "array") {
          for (const item of leaf.value.items)
            if (item.kind !== "string")
              out.push({
                span: item,
                message: `invalid type: ${describe(item)}, expected a string`,
                severity: "error",
              });
        } else {
          out.push({
            span: leaf.value,
            message: `invalid type: ${describe(leaf.value)}, expected ${takes}`,
            severity: "error",
          });
        }
      }
    }
    // systemd refuses a word it does not know where the unit is started; rbm writes it as it is.
    if (
      !launchd &&
      field.type === "restart" &&
      kind === "string" &&
      !RESTARTS.includes(text)
    ) {
      out.push({
        span: where,
        message: `systemd takes ${expected(RESTARTS)} for \`Restart=\``,
        severity: "warning",
      });
    }
    // A struct a dotted key reaches, `systemd.unit_dir`, has its members checked as a table's are.
    const nested = fieldsAt([...scope, ...prefix, name]);
    if (field.struct && nested.kind === "struct")
      out.push(
        ...inside(group, [...prefix, name], scope, nested.settings, launchd),
      );
  }
  return out;
}

/** A key twice among the entries of one scope, and a value that a dotted key reaches into: the reader of TOML refuses both, the second as `duplicate key`. */
function repeated(entries: Entry[]): Finding[] {
  const out: Finding[] = [];
  const own = new Map<string, Entry>();
  const deeper = new Map<string, Entry[]>();
  for (const entry of entries) {
    const [first] = entry.parts;
    if (!first) continue;
    const before = own.get(first.name);
    if (entry.parts.length === 1) {
      // A key twice, or a key over the table a dotted key began before it.
      // The part written again is pointed at, as rbm points at it.
      if (before || deeper.has(first.name))
        out.push(refuse(entry.parts[entry.parts.length - 1], "duplicate key"));
      own.set(first.name, entry);
    } else if (before) {
      // Nothing is extended by a dotted key; an inline table not even by its own pairs.
      const sealed = before.value?.kind === "inline-table";
      out.push(
        refuse(
          sealed ? entry.key : first,
          `cannot extend value of type ${sealed ? "inline table" : KINDS[before.value?.kind ?? ""]} with a dotted key`,
        ),
      );
    } else {
      const list = deeper.get(first.name) ?? [];
      list.push(entry);
      deeper.set(first.name, list);
    }
    if (entry.value?.kind === "inline-table")
      out.push(...repeated(entry.value.pairs));
    for (const item of entry.value?.kind === "array" ? entry.value.items : [])
      if (item.kind === "inline-table") out.push(...repeated(item.pairs));
  }
  // What the dotted keys hold is a table of its own, checked the same way.
  for (const list of deeper.values())
    out.push(
      ...repeated(
        list.map((entry) => ({ ...entry, parts: entry.parts.slice(1) })),
      ),
    );
  return out;
}

/** The headers of the file against each other and against the keys: a table twice, a header over a key, a key over a header, is `duplicate key`. */
function headers(file: RbmFile): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  const tables = file.doc.tables;
  for (const table of tables.slice(1)) {
    if (!table.header) continue;
    const last = table.parts[table.parts.length - 1];
    // `[default]` over `default.restart = …`, or `[[services]]` over `services = …`: by the table that owns the name, where it stands before.
    const dot = table.name.lastIndexOf(".");
    const owner =
      dot === -1 ? tables[0] : file.tables.get(table.name.slice(0, dot));
    const taken = owner?.entries.some(
      (entry) =>
        entry.parts[0]?.name === last.name && entry.end < table.header!.start,
    );
    if (taken || (!table.array && seen.has(table.name)))
      out.push(refuse(last, "duplicate key"));
    seen.add(table.name);
  }
  // A key under a table whose name a header under that table took before: `[default.environment]`, then `environment = {}` in `[default]`.
  for (const table of tables) {
    if (table.array) continue;
    for (const entry of table.entries) {
      if (entry.parts.length !== 1) continue;
      const name = table.name
        ? `${table.name}.${entry.parts[0].name}`
        : entry.parts[0].name;
      if (
        tables.some(
          (other) =>
            other.header &&
            other.name === name &&
            other.header.start < entry.start,
        )
      )
        out.push(refuse(entry.key, "duplicate key"));
    }
  }
  return out;
}

/** The first mistake of TOML in `text`, and where it is. */
export function syntaxOf(text: string): Finding | null {
  const bom = text.startsWith("﻿") ? 1 : 0;
  try {
    parseTOML(text.slice(bom), { tomlVersion: "1.1" });
    return null;
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    let at = error.index + bom;
    // A header without its closing bracket is read on over the line break: said as rbm says it, at the end of its line.
    const eol = text.lastIndexOf("\n", at);
    const line = text.slice(text.lastIndexOf("\n", eol - 1) + 1, eol);
    if (
      /same line/.test(error.message) &&
      at >= eol &&
      eol > 0 &&
      /^\s*\[{1,2}[^\]]*$/.test(line)
    )
      return {
        span: { start: eol - 1, end: eol },
        message: line.trimStart().startsWith("[[")
          ? "unclosed array table, expected `]]`"
          : "unclosed table, expected `]`",
        severity: "error",
      };
    // At the end of a line the line break is not what is wrong: the character before it.
    if (text[at] === "\n" && text[at - 1] !== "\n") at--;
    return {
      span: { start: at, end: at + 1 },
      message: error.message,
      severity: "error",
    };
  }
}

/** The `healthcheck` of a service: its `test` and its durations, as rbm reads them. Its kinds are refused by `inside`. */
function healthcheckOf(service: Service): Finding[] {
  const out: Finding[] = [];
  const add = (span: Span, message: string) =>
    out.push({ span, message, severity: "error" });
  const group = under(service.leaves, []).get("healthcheck") ?? [];
  // The key of the table: the `healthcheck` of a dotted key, of a header, or before an inline table.
  const table = service.extra.find(
    (scope) => scope.name === "services.healthcheck",
  );
  const key = group[0]?.parts[0].span ?? table?.above[0]?.span;
  const members = group.filter((leaf) => leaf.path.length === 2);
  const own = group.find((leaf) => leaf.path.length === 1);
  // A table that is no table is refused as one; nothing in it is read.
  if (own && own.value?.kind !== "inline-table") return out;
  const test = members.find((leaf) => leaf.path[1] === "test")?.value;
  if (!test) {
    if (key) add(key, "`[services.healthcheck]` names no `test`");
  } else if (test.kind === "array") {
    const tokens: Token[] = [];
    for (const item of test.items) {
      if (item.kind === "string")
        tokens.push({ text: item.text ?? "", span: item, number: false });
      else if (item.kind === "integer")
        tokens.push({
          text: String(integerOf(item)),
          span: item,
          number: true,
        });
      else {
        // A word is a string or a number; the reader stops at the first that is neither.
        add(item, TAKES);
        return out;
      }
    }
    const fault =
      tokens.length === 0 ? { span: test, message: TAKES } : commandOf(tokens);
    if (fault) add(fault.span, fault.message);
  }
  for (const [field, least] of DURATIONS) {
    const value = members.find((leaf) => leaf.path[1] === field)?.value;
    if (value?.kind !== "string") continue;
    const text = value.text ?? "";
    const seconds = secondsOf(text);
    if (seconds === null)
      add(value, `\`${field}\` is \`${text}\`, and ${A_DURATION}`);
    else if (seconds > DAY)
      add(value, `\`${field}\` is \`${text}\`, and at most \`24h\``);
    else if (seconds < least)
      add(
        value,
        `\`${field}\` is \`${text}\`, and at least \`${written(least)}\``,
      );
  }
  return out;
}

/** A line under a key of the `[Unit]` section of a service: one line, and not empty. */
function unitLine(
  name: string,
  key: string,
  value: Value,
  add: (span: Span, message: string) => void,
): void {
  if (value.kind !== "string") return;
  if ((value.text ?? "").includes("\n"))
    add(value, `${name}: the value of \`unit.${key}\` must fit on one line`);
  else if ((value.text ?? "").trim() === "")
    add(value, `${name}: \`unit.${key}\` must not be empty`);
}

/** Whether the section of a manager says something: `[launchd]` by itself is nothing. */
function says(
  file: RbmFile,
  table: string,
): { given: boolean; key: Span | null } {
  const group = under(file.leaves, []).get(table) ?? [];
  return {
    given:
      group.some((leaf) => leaf.path.length === 2) ||
      group.some(
        (leaf) =>
          leaf.value?.kind === "inline-table" && leaf.value.pairs.length > 0,
      ),
    key: group[0]?.parts[0].span ?? null,
  };
}

/** What a file for launchd cannot say, as rbm refuses it before any command. */
function launchdOf(file: RbmFile, directory: string): Finding[] {
  const out: Finding[] = [];
  const add = (span: Span, message: string) =>
    out.push({ span, message, severity: "error" });
  // An XML comment holds no `--`.
  if (directory.includes("--"))
    add(
      { start: 0, end: 0 },
      `${directory}/rbm.toml has \`--\` in its path, which the note rbm writes into a plist cannot hold`,
    );
  const defaultSeconds = at(file.leaves, ["default", "restart_sec"])?.value;
  for (const service of file.services) {
    const name = service.name?.value?.text ?? "";
    const members = under(service.leaves, []);
    const options = members
      .get("options")
      ?.find((leaf) => leaf.path.length === 2);
    if (options)
      add(
        options.parts[1].span,
        `${name}: \`options\` are settings of systemd; launchd has none, \`${options.path[1]}\` included`,
      );
    const unit = members.get("unit")?.find((leaf) => leaf.path.length === 2);
    if (unit)
      add(
        unit.parts[1].span,
        `${name}: \`unit.${unit.path[1]}\` is a key of systemd's \`[Unit]\` section; launchd has none`,
      );
    const restart = setting(service.leaves, "restart")?.value;
    if (
      restart?.kind === "string" &&
      !LAUNCHD_RESTARTS.includes(restart.text ?? "")
    )
      add(
        restart,
        `${name}: \`restart = "${restart.text}"\` is a policy of systemd; under launchd it is always, on-failure or never`,
      );
    // The service's own number of seconds, or that of `[default]`.
    const seconds =
      setting(service.leaves, "restart_sec")?.value ?? defaultSeconds;
    if (seconds) {
      const text =
        seconds.kind === "integer"
          ? String(integerOf(seconds))
          : (scalar(seconds) ?? "");
      if (!isWhole(text))
        add(
          seconds,
          `${name}: \`restart_sec = "${text}"\` is a time of systemd; under launchd it is a number of seconds`,
        );
    }
  }
  return out;
}

/** Everything that is wrong with a file, in the words of rbm. `directory` is where the file is; `machine` is the manager of the machine, which rbm takes a file to be for where it names none. */
export function check(
  text: string,
  directory: string,
  machine: "systemd" | "launchd" = "systemd",
): Finding[] {
  const syntax = syntaxOf(text);
  const file = read(text);
  if (syntax) {
    // A key twice is said as rbm says it, and everywhere it stands: the parser has its own words for it, and the first one only.
    if (/multiple times/i.test(syntax.message)) {
      const twice = [
        ...file.doc.tables.flatMap((table) => repeated(table.entries)),
        ...headers(file),
      ];
      if (twice.length > 0) return ordered(twice);
    }
    return [syntax];
  }
  const out: Finding[] = [];
  const add = (
    span: Span,
    message: string,
    severity: "error" | "warning" = "error",
  ) => out.push({ span, message, severity });

  // A key twice, in the tables of the file and in what they hold.
  for (const table of file.doc.tables) out.push(...repeated(table.entries));
  out.push(...headers(file));

  // The file is for one manager; where it names none, for that of the machine.
  const systemd = says(file, "systemd");
  const launchd = says(file, "launchd");
  const forLaunchd = launchd.given || (!systemd.given && machine === "launchd");

  // The top of the file, and what its tables take in turn.
  out.push(...inside(file.leaves, [], [], ROOT, forLaunchd));
  for (const item of setting(file.leaves, "submodules")?.value?.items ?? []) {
    if (item.kind === "string" && !isBelow(item.text ?? ""))
      add(
        item,
        `submodule \`${item.text}\` is not a directory below ${directory}`,
      );
  }
  const defaults = under(file.leaves, ["default"]);
  for (const item of defaults
    .get("source_scripts")
    ?.find((leaf) => leaf.value?.kind === "array")?.value?.items ?? []) {
    if (item.kind === "string" && (item.text ?? "").trim() === "")
      add(item, "source scripts must not be empty");
  }
  for (const leaf of defaults.get("environment") ?? []) {
    if (leaf.path.length === 3 && !isVariableName(leaf.path[2]))
      add(leaf.parts[2].span, `${leaf.path[2]} is not a variable name`);
  }

  // The file is for one manager.
  if (systemd.given && launchd.given && launchd.key)
    add(
      launchd.key,
      "the file has a `[systemd]` section and a `[launchd]` one: it is for one manager",
    );
  if (forLaunchd) out.push(...launchdOf(file, directory));

  // `services` is a list of tables: a header under it is refused as a map.
  // A header under `services`, or a dotted key that makes it a map, is refused above, where the tables of the file are checked.
  for (const leaf of under(file.leaves, []).get("services") ?? []) {
    if (leaf.value?.kind === "array") {
      for (const item of leaf.value.items) {
        if (item.kind !== "inline-table")
          add(item, `invalid type: ${describe(item)}, expected struct Service`);
      }
    }
  }

  // Each service as rbm goes through them, in the order of the file.
  const declared = file.services.map((service) =>
    unitFileName(service.name?.value?.text ?? ""),
  );
  const seen: string[] = [];
  for (const service of file.services) {
    out.push(...inside(service.leaves, [], ["services"], SERVICE, forLaunchd));
    const name = service.name?.value;
    if (!service.name) add(service.scope.span, "missing field `name`");
    if (!service.command) add(service.scope.span, "missing field `command`");
    if (name?.kind !== "string") continue;
    const unit = unitFileName(name.text ?? "");
    if (!isUnitName(name.text ?? "")) {
      add(
        name,
        `\`${name.text}\` is not a unit name: letters, digits, ., _, @ and -, not starting with a symbol`,
      );
    } else if ((extensionOf(name.text ?? "") ?? "service") !== "service") {
      add(name, `${name.text} is not a service unit`);
    }
    const command = service.command?.value;
    if (command?.kind === "string" && (command.text ?? "").trim() === "")
      add(command, `${name.text}: command must not be empty`);
    const description = setting(service.leaves, "description")?.value;
    if (description?.kind === "string" && description.text?.includes("\n")) {
      add(description, `${name.text}: description must fit on one line`);
    }
    for (const leaf of under(service.leaves, []).get("options") ?? []) {
      if (leaf.path.length !== 2) continue;
      if (!isSettingName(leaf.path[1]))
        add(leaf.parts[1].span, `${leaf.path[1]} is not the name of a setting`);
      else if (
        leaf.value?.kind === "string" &&
        leaf.value.text?.includes("\n")
      ) {
        add(
          leaf.value,
          `${name.text}: the value of \`${leaf.path[1]}\` must fit on one line`,
        );
      }
    }
    // The keys of the `[Unit]` section: named as systemd names them, and none of those rbm writes.
    for (const leaf of under(service.leaves, []).get("unit") ?? []) {
      if (leaf.path.length !== 2) continue;
      const key = leaf.path[1];
      const value = leaf.value;
      if (key === "Description" || key === "Requires")
        add(leaf.parts[1].span, `\`unit.${key}\` is written by rbm itself`);
      else if (!isUnitKey(key))
        add(
          leaf.parts[1].span,
          `\`${key}\` is not the name of a key of the \`[Unit]\` section`,
        );
      else if (value?.kind === "string")
        unitLine(name.text ?? "", key, value, add);
      else if (value?.kind === "array") {
        if (value.items.length === 0)
          add(value, `${name.text}: \`unit.${key}\` must not be empty`);
        for (const item of value.items)
          if (item.kind === "string") unitLine(name.text ?? "", key, item, add);
      }
    }
    for (const item of setting(service.leaves, "source_scripts")?.value
      ?.items ?? []) {
      if (item.kind === "string" && (item.text ?? "").trim() === "")
        add(item, `${name.text}: source scripts must not be empty`);
    }
    for (const leaf of under(service.leaves, []).get("environment") ?? []) {
      if (leaf.path.length === 2 && !isVariableName(leaf.path[1]))
        add(leaf.parts[1].span, `${leaf.path[1]} is not a variable name`);
    }
    const requires = setting(service.leaves, "requires")?.value;
    for (const [i, dependency] of stringsOf(requires).entries()) {
      const item = requires?.kind === "array" ? requires.items[i] : undefined;
      if (!item) continue;
      if (name.text === dependency || unit === dependency)
        add(item, `${unit} cannot require itself`);
      else if (!declared.includes(unitFileName(dependency)))
        add(item, `${unit} requires ${dependency}, which is not defined`);
    }
    if (seen.includes(unit)) add(name, `${unit} is defined twice`);
    seen.push(unit);
    out.push(...healthcheckOf(service));
  }
  return ordered(out);
}

/** From the top of the file down, each finding once. */
function ordered(findings: Finding[]): Finding[] {
  return [...findings]
    .sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end)
    .filter(
      (finding, i, all) =>
        !all.slice(0, i).some((other) => same(other, finding)),
    );
}

function same(a: Finding, b: Finding): boolean {
  return (
    a.span.start === b.span.start &&
    a.span.end === b.span.end &&
    a.message === b.message
  );
}
