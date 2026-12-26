/**
 * What rbm refuses a file by, said in its words, all of it at once where rbm
 * stops at the first. A mistake of TOML itself comes from the parser; then
 * come the rules of rbm: a setting no table takes, one of the wrong kind, a
 * service without a name, a name that is not one for a unit.
 */

import { ParseError, parseTOML } from "toml-eslint-parser";
import type { Entry, Span, Value } from "../toml/scan.ts";
import {
  type Leaf,
  type RbmFile,
  read,
  setting,
  stringsOf,
  under,
} from "./file.ts";
import {
  type Setting,
  DEFAULTS,
  ROOT,
  SERVICE,
  SYSTEMD,
  extensionOf,
  fieldsAt,
  isBelow,
  isSettingName,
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
    case "integer": {
      // The number as it is, not as it is written: `0x10` is refused as `16`.
      const digits = value.raw.replace(/_/g, "");
      const marked = digits.replace(/^[+-]/, "");
      const radix = /^0x/.test(marked)
        ? 16
        : /^0o/.test(marked)
          ? 8
          : /^0b/.test(marked)
            ? 2
            : 10;
      // JavaScript reads `0x10` by itself, and no other mark.
      const number =
        radix === 8 || radix === 2
          ? parseInt(marked.slice(2), radix)
          : parseInt(digits, radix);
      return `integer \`${digits.startsWith("-") ? -number : number}\``;
    }
    default:
      return `integer \`${value.raw}\``;
  }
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

/** What is wrong with the members under `prefix` of a struct that takes `fields`. `scope` is the struct's own path from the top of the file, for the structs a dotted key reaches. */
function inside(
  leaves: Leaf[],
  prefix: string[],
  scope: string[],
  fields: Setting[],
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
      field.type === "restart"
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
        scalar === "services" || scalar === "list" ? "array" : scalar;
      if (kind !== wants) {
        const says = field.struct
          ? `struct ${field.struct}`
          : wanted(field.type);
        out.push({
          span: where,
          message: `invalid type: ${describe(own?.value ?? null)}, expected ${says}`,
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
      }
    }
    // What stands in a map of variables or of settings is a variable each: a string, an integer or a boolean.
    if (scalar === "map" && kind === "map" && !field.struct) {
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
    if (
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
      out.push(...inside(group, [...prefix, name], scope, nested.settings));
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

/** Everything that is wrong with a file, in the words of rbm. `directory` is where the file is. */
export function check(text: string, directory: string): Finding[] {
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

  // The top of the file, and what its tables take in turn.
  out.push(...inside(file.leaves, [], [], ROOT));
  for (const item of setting(file.leaves, "submodules")?.value?.items ?? []) {
    if (item.kind === "string" && !isBelow(item.text ?? ""))
      add(
        item,
        `submodule \`${item.text}\` is not a directory below ${directory}`,
      );
  }
  out.push(...inside(file.leaves, ["systemd"], [], SYSTEMD));
  out.push(...inside(file.leaves, ["default"], [], DEFAULTS));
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
    out.push(...inside(service.leaves, [], ["services"], SERVICE));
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
