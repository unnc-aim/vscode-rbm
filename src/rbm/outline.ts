/**
 * The outline of an rbm.toml, for the Outline view and the breadcrumbs, and
 * what folds away: comment lines in a run, and a setting written on several
 * lines.
 */

import {
  type Document,
  type Entry,
  type Span,
  type Table,
  type Value,
  alone,
  lineOf,
  scalar,
} from "../toml/scan.ts";
import type { RbmFile } from "./file.ts";

export type OutlineKind = "table" | "service" | "setting" | "list";

export interface Outline {
  name: string;
  /** What stands next to the name: the value as written, or what a service does. */
  detail: string;
  kind: OutlineKind;
  /** From the first character to the last. */
  span: Span;
  /** The name itself, where the cursor goes to. */
  selection: Span;
  children: Outline[];
}

export interface Fold {
  start: number;
  end: number;
  kind: "comment" | "value";
}

const WIDTH = 80;

/** A value as it is written, on one line and cut short. */
function brief(value: Value | null | undefined): string {
  const text = value?.raw.replace(/\s+/g, " ").trim() ?? "";
  return text.length > WIDTH ? `${text.slice(0, WIDTH - 1)}…` : text;
}

/** What a list of inline tables calls its elements: their `name` or their `path`, else their place. */
function itemName(
  item: Value,
  index: number,
): { name: string; selection: Span } {
  const pair = item.pairs.find(
    (one) => one.name === "name" || one.name === "path",
  );
  const name = pair ? scalar(pair.value) : null;
  return name !== null
    ? { name, selection: pair?.value ?? item }
    : { name: `#${index + 1}`, selection: item };
}

/** An inline table of a list: a service, or what else it says. */
function ofItem(item: Value, index: number, kind: OutlineKind): Outline {
  const { name, selection } = itemName(item, index);
  const says =
    item.pairs.find((pair) => pair.name === "description") ??
    item.pairs.find((pair) => pair.name === "command");
  return {
    name,
    detail: scalar(says?.value) ?? "",
    kind,
    span: item,
    selection,
    children: item.pairs.map((pair) => ofEntry(pair)),
  };
}

/** A setting, and what an inline table or a list of its value holds. */
function ofEntry(entry: Entry): Outline {
  const { value } = entry;
  const children: Outline[] = [];
  if (value?.kind === "inline-table")
    children.push(...value.pairs.map((pair) => ofEntry(pair)));
  if (
    value?.kind === "array" &&
    value.items.some((item) => item.kind === "inline-table")
  ) {
    const kind =
      entry.parts.at(-1)?.name === "services" ? "service" : "setting";
    value.items.forEach((item, index) => {
      if (item.kind === "inline-table")
        children.push(ofItem(item, index, kind));
    });
  }
  return {
    name: entry.name,
    detail: children.length > 0 ? "" : brief(value),
    kind:
      children.length > 0
        ? value?.kind === "array"
          ? "list"
          : "table"
        : "setting",
    span: { start: entry.start, end: entry.end },
    selection: entry.key,
    children,
  };
}

/** A table of the file: a service by its name, another by the last part of its header. */
function ofTable(table: Table): Outline {
  const header = table.header ?? { start: table.start, end: table.start };
  const last = table.parts[table.parts.length - 1];
  const children = table.entries.map((entry) => ofEntry(entry));
  if (table.array && table.name === "services") {
    const name = table.entries.find((entry) => entry.name === "name");
    const says =
      table.entries.find((entry) => entry.name === "description") ??
      table.entries.find((entry) => entry.name === "command");
    return {
      name: name?.value?.text || "service",
      detail: scalar(says?.value) ?? brief(says?.value),
      kind: "service",
      span: { start: table.lineStart, end: table.end },
      selection: name?.value ?? header,
      children,
    };
  }
  return {
    name: last?.name ?? "",
    detail: "",
    kind: "table",
    span: { start: table.lineStart, end: table.end },
    selection: last ?? header,
    children,
  };
}

/** The outline of a file: the settings at its top, then its tables in the order of the text, a table under the one it belongs to. */
export function outlineOf(file: RbmFile): Outline[] {
  const { doc } = file;
  const tops = doc.tables[0].entries.map((entry) => ofEntry(entry));
  const named = new Map<string, Outline>();
  const rest: Outline[] = [];
  let service: Outline | undefined;
  for (const table of doc.tables.slice(1)) {
    const outline = ofTable(table);
    if (outline.kind === "service") service = outline;
    // `[default.environment]` belongs to `[default]`, and `[services.environment]` to the last service.
    const dot = table.name.lastIndexOf(".");
    const parent =
      (!table.array && table.name.startsWith("services.")
        ? service
        : undefined) ??
      (dot === -1 ? undefined : named.get(table.name.slice(0, dot)));
    if (parent) parent.children.push(outline);
    else rest.push(outline);
    if (!table.array) named.set(table.name, outline);
  }
  return [...tops, ...rest];
}

/** What folds away: comment lines in a run of two or more, and a setting on several lines. */
export function foldsOf(doc: Document): Fold[] {
  const folds: Fold[] = [];
  let start = -1;
  let last = -2;
  for (const line of doc.comments
    .filter((comment) => alone(doc, comment))
    .map((comment) => lineOf(doc, comment.start))) {
    if (line === last + 1) {
      last = line;
      continue;
    }
    if (last > start) folds.push({ start, end: last, kind: "comment" });
    start = last = line;
  }
  if (last > start) folds.push({ start, end: last, kind: "comment" });
  for (const table of doc.tables) {
    for (const entry of table.entries) {
      const first = lineOf(doc, entry.start);
      const end = lineOf(doc, entry.end - 1);
      if (end > first) folds.push({ start: first, end, kind: "value" });
    }
  }
  return folds.sort((a, b) => a.start - b.start || a.end - b.end);
}
