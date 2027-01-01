/**
 * Changing an rbm.toml as its author would: a line added where the file has
 * its kind, in the style the file is written in, and nothing else touched.
 */

import { type Value, lineOf, literal } from "../toml/scan.ts";
import type { Edit } from "./format.ts";
import {
  type Leaf,
  type RbmFile,
  type Scope,
  type Service,
  leavesOf,
  scopesOf,
  setting,
} from "./file.ts";

/** A setting on a line of its own, after the last line of a table, or after `after` where that is a line's end. */
export function lineAfter(scope: Scope, after: number, line: string): Edit {
  const indent =
    scope.entries[scope.entries.length - 1]?.indent ?? scope.indent;
  return { span: { start: after, end: after }, text: `\n${indent}${line}` };
}

/** What stands before the offset on its line. */
function indentOf(text: string, at: number): string {
  return text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
}

/** A pair inside the inline table `value`, after its last pair. */
export function pairInside(text: string, value: Value, pair: string): Edit {
  const last = value.pairs[value.pairs.length - 1];
  if (!last) {
    // An inline table on several lines gets a line before its closing brace.
    if (value.raw.includes("\n")) {
      const close = text.lastIndexOf("\n", value.end - 2) + 1;
      return {
        span: { start: close, end: close },
        text: `${indentOf(text, value.end - 1)}${pair}\n`,
      };
    }
    // `{}` or `{ }`: right after the opening brace and the blank space behind it.
    const blank = /^\s*/.exec(value.raw.slice(1))?.[0].length ?? 0;
    const at = value.start + 1 + blank;
    return {
      span: { start: at, end: at },
      text: `${blank ? "" : " "}${pair} `,
    };
  }
  // With pairs, after the last: on its line with a comma, or on a line of its own in a table on several lines.
  if (value.raw.includes("\n"))
    return {
      span: { start: last.end, end: last.end },
      text: `,\n${indentOf(text, last.start)}${pair}`,
    };
  return { span: { start: last.end, end: last.end }, text: `, ${pair}` };
}

/**
 * A variable for a service or for `[default]`, in the style of the file: in
 * the inline table that is there, as a line `environment.KEY = value` when the
 * file writes its variables so, or as a new `environment = { KEY = value }`.
 */
export function addVariable(
  file: RbmFile,
  scope: Scope,
  name: string,
  value: string,
): Edit[] {
  const pair = `${name} = ${literal(value)}`;
  const own = setting(leavesOf(scope.entries, []), "environment")?.entry?.value;
  if (own?.kind === "inline-table") return [pairInside(file.text, own, pair)];
  if (scope.value)
    return [pairInside(file.text, scope.value, `environment = { ${pair} }`)];
  // A table of variables that is there: `[default.environment]`, or `[services.environment]` of the service.
  const service = file.services.find((one) => scopesOf(one).includes(scope));
  const table =
    service?.environmentTable ??
    (scope === file.defaults ? file.environmentTable : null);
  if (table) return [lineAfter(table, table.end, pair)];
  if (file.dottedEnvironment) {
    const dotted = scope.entries.filter(
      (entry) =>
        entry.parts.length === 2 && entry.parts[0].name === "environment",
    );
    const last = dotted[dotted.length - 1];
    const at = last?.lineEnd ?? scope.end;
    return [
      {
        span: { start: at, end: at },
        text: `\n${last?.indent ?? scope.indent}environment.${pair}`,
      },
    ];
  }
  return [lineAfter(scope, scope.end, `environment = { ${pair} }`)];
}

/** A `[default]` table for a file that has none, holding `line`: after the settings at the top of the file, or before the first table. */
export function addDefaults(file: RbmFile, line: string): Edit {
  const root = file.doc.tables[0];
  const last = root.entries[root.entries.length - 1];
  if (last)
    return {
      span: { start: last.lineEnd, end: last.lineEnd },
      text: `\n\n[default]\n${line}`,
    };
  const first = file.doc.tables[1];
  if (!first) {
    // A blank line before the new table, unless the file is empty.
    const blank =
      file.text === "" ? "" : file.text.endsWith("\n") ? "\n" : "\n\n";
    return {
      span: { start: file.text.length, end: file.text.length },
      text: `${blank}[default]\n${line}\n`,
    };
  }
  // The comments and blank lines over the first header go with it: the new table stands above them.
  let at = first.start;
  while (at > 0) {
    const above = file.doc.lineStarts[lineOf(file.doc, at - 1)];
    if (!/^\s*(#|$)/.test(file.text.slice(above, at))) break;
    at = above;
  }
  return { span: { start: at, end: at }, text: `[default]\n${line}\n\n` };
}

/** A setting on a line of its own at the end of a table. */
export function addSetting(scope: Scope, line: string): Edit {
  return lineAfter(scope, scope.end, line);
}

/** The variable `name` of a scope, where the scope writes it itself. */
export function variableIn(scope: Scope, name: string): Leaf | undefined {
  return leavesOf(scope.entries, scope.above).find(
    (leaf) =>
      leaf.path.length === 2 &&
      leaf.path[0] === "environment" &&
      leaf.path[1] === name,
  );
}

/** A variable's value, where it is written. */
export function setValue(leaf: Leaf, value: string): Edit | null {
  return leaf.value
    ? {
        span: { start: leaf.value.start, end: leaf.value.end },
        text: literal(value),
      }
    : null;
}

/** The variables of scopes, by name, the first scope saying the least: a service says what `[default]` says, and more. */
export function variablesOf(scopes: Scope[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const scope of scopes) {
    // The header of a table of variables stands above its settings: `[default.environment]`.
    for (const leaf of leavesOf(scope.entries, scope.above)) {
      const text = leaf.value?.text ?? leaf.value?.raw;
      if (
        leaf.path.length === 2 &&
        leaf.path[0] === "environment" &&
        text !== undefined
      )
        out.set(leaf.path[1], text);
    }
  }
  return out;
}

/** What a service is called on the command line: its name without the suffix. */
export function shortName(service: Service): string | null {
  const name = service.name?.value?.text;
  return name === undefined || name === null
    ? null
    : name.replace(/\.service$/, "");
}
