/**
 * What can be written where the cursor is in an rbm.toml: the settings a table
 * takes, the values a setting takes, the tables the file is made of, and the
 * names of the file's services where one is required.
 */

import {
  type Entry,
  type KeyPart,
  type Span,
  type Table,
  type Value,
  chainAt,
  lineOf,
  pairsInside,
  quote,
  scalar,
  tableAt,
} from "../toml/scan.ts";
import {
  type RbmFile,
  type Scope,
  defaultScopes,
  leavesOf,
  owns,
  scopesOf,
} from "./file.ts";
import {
  POLICIES,
  RESTARTS,
  ROOT,
  SHELLS,
  TARGETS,
  UNIT_SETTINGS,
  detailOf,
  fieldsAt,
} from "./schema.ts";

export interface Suggestion {
  label: string;
  kind: "setting" | "value" | "table" | "variable";
  detail?: string;
  /** What it means, as Markdown. */
  documentation?: string;
  /** What goes in, when not the label: a snippet with tab stops. */
  insert?: string;
  /** What the completion replaces. */
  replace: Span;
}

/** What the machine says, which the text alone does not. */
export interface Around {
  /** Scripts a shell could source, as `source_scripts` takes them. */
  scripts?: string[];
  /** Directories below the workspace with an rbm.toml, as `submodules` takes them. */
  submodules?: string[];
}

/** Where the cursor is, as far as a completion cares. */
interface Place {
  table: Table;
  /** A table header: the tables that can be opened here. */
  header: boolean;
  /** In a key, not yet at a value. */
  key: boolean;
  /** The entries around the cursor: those of the table, or the pairs of an inline table. */
  entries: Entry[];
  /** The setting the cursor is in, when there is one. */
  entry: Entry | null;
  /** The inline table it is a pair of, when it is one. */
  owner: Entry | null;
  /** The path of the scope, from the top of the file: `default` in `[default]`. */
  path: string[];
  /** The part of the key the cursor is in, and the parts of the path before it. */
  part: KeyPart | null;
  before: string[];
  /** Of a value: its setting by name, the value, and the element of a list the cursor is in. */
  setting: string;
  value: Value | null;
  item: Value | undefined;
  /** What a completion replaces. */
  replace: Span;
}

/** The inline table the cursor is among the pairs of: the value itself, or the item of a list it is in. */
function boxAt(value: Value | null, at: number): Value | null {
  if (value?.kind === "inline-table") return value;
  if (value?.kind === "array")
    return (
      value.items.find(
        (item) =>
          item.kind === "inline-table" && item.start <= at && at <= item.end,
      ) ?? null
    );
  return null;
}

/** Where the cursor is in `file`. */
export function placeAt(file: RbmFile, at: number): Place {
  const { doc } = file;
  const table = tableAt(doc, at);
  const chain = chainAt(table.entries, at);
  const entry = chain.at(-1) ?? null;
  const owner = chain.at(-2) ?? null;
  const place: Place = {
    table,
    header: false,
    key: false,
    entries: table.entries,
    entry,
    owner,
    path: table.parts.map((part) => part.name),
    part: null,
    before: [],
    setting: "",
    value: entry?.value ?? null,
    item: undefined,
    replace: { start: at, end: at },
  };
  if (
    table.header &&
    table.lineStart === doc.lineStarts[lineOf(doc, at)] &&
    at <= table.header.end
  ) {
    place.header = true;
    place.replace = table.header;
    return place;
  }
  if (owner) {
    place.entries = pairsInside(owner.value);
    place.path.push(
      ...chain.slice(0, -1).map((one) => one.parts.at(-1)?.name ?? ""),
    );
  }
  const key = entry?.parts ?? [];
  // The cursor right after the dot that ends a key: a part is to be written under those before it.
  const afterDot =
    entry !== null && /^\s*\.\s*$/.test(file.text.slice(entry.key.end, at));
  if (!entry || entry.equals < 0 || at <= entry.key.end || afterDot) {
    place.key = true;
    if (afterDot) {
      place.before = key.map((part) => part.name);
      place.replace = { start: at, end: at };
      return place;
    }
    place.part = entry
      ? (key.find((p) => p.start <= at && at <= p.end) ?? null)
      : null;
    const last = place.part ?? key.at(-1);
    if (last) {
      place.replace = { start: last.start, end: at };
      place.before = key.slice(0, key.indexOf(last)).map((part) => part.name);
    }
    return place;
  }
  // Between the pairs of an inline table, or of an item of a list, or in an empty one: a key goes there.
  const box = boxAt(entry.value, at);
  if (entry.value && box && at <= entry.value.end) {
    place.owner = entry;
    place.entry = null;
    place.entries = box.pairs;
    place.path.push(entry.parts.at(-1)?.name ?? "");
    place.key = true;
    place.value = null;
    return place;
  }
  const parts = key.map((part) => part.name);
  if (place.value?.kind === "array") {
    place.item = place.value.items.find(
      (one) => one.start <= at && at <= one.end,
    );
    if (place.item) place.replace = place.item;
    else place.replace = { start: at, end: at };
  } else if (place.value) {
    place.replace = { start: place.value.start, end: place.value.end };
  }
  // A variable or a setting of a unit takes any value; the setting it belongs to is not the one that says which.
  place.setting =
    fieldsAt(place.path).kind === "none" ? "" : (parts.at(-1) ?? "");
  return place;
}

/** The variables the file writes anywhere. */
export function variableNames(file: RbmFile): string[] {
  const names = new Set<string>();
  const scopes: Scope[] = [
    ...defaultScopes(file),
    file.systemd,
    ...file.services.flatMap(scopesOf),
  ].filter((scope) => scope !== null);
  for (const scope of scopes) {
    for (const leaf of leavesOf(scope.entries, scope.above)) {
      if (leaf.path.length === 2 && leaf.path[0] === "environment")
        names.add(leaf.path[1]);
    }
  }
  return [...names].sort();
}

/** What can be written where the cursor is in a key: what the path holds, less what the scope has already. */
function settingsAt(file: RbmFile, place: Place): Suggestion[] {
  const others = place.entries.filter((entry) => entry !== place.entry);
  const has = new Set(others.map((entry) => entry.parts[0]?.name));
  const typed = place.entry?.parts[0]?.name;
  // A map is written as an inline table, or as lines with a dot; the snippet is for another line of the latter.
  const lines = (name: string) =>
    others.some(
      (entry) => entry.parts.length > 1 && entry.parts[0].name === name,
    );
  const whole = (name: string) =>
    others.some(
      (entry) => entry.parts.length === 1 && entry.parts[0].name === name,
    );
  const fields = fieldsAt([...place.path, ...place.before]);
  if (fields.kind === "none") return [];
  // A variable takes any name: the file's are offered; a setting of a unit, the ones robots often set.
  if (fields.kind === "variables" || fields.kind === "unit") {
    const names =
      fields.kind === "variables" ? variableNames(file) : UNIT_SETTINGS;
    return names
      .filter((name) => !has.has(name))
      .map((name) => ({
        label: name,
        kind: "variable" as const,
        ...(fields.kind === "unit" ? { detail: "a setting of the unit" } : {}),
        replace: place.replace,
      }));
  }
  return fields.settings
    .filter((field) => field.name !== typed || field.snippet !== undefined)
    .filter(
      (field) => !file.tables.has(field.name) || field.name === "services",
    )
    .filter(
      (field) =>
        !has.has(field.name) ||
        (field.snippet !== undefined &&
          lines(field.name) &&
          !whole(field.name)),
    )
    .map((field) => ({
      label: field.name,
      kind: "setting" as const,
      detail: detailOf(field),
      documentation: field.doc,
      insert: field.snippet && place.part === null ? field.snippet : field.name,
      replace: place.replace,
    }));
}

/** The tables that can be opened where a header is being written. */
function tablesAt(file: RbmFile, place: Place): Suggestion[] {
  // A table is opened once: `[[services]]` as often as there are services.
  return ROOT.filter(
    (field) =>
      field.type !== "list" &&
      (field.name === "services" || !file.tables.has(field.name)),
  )
    .filter(
      (field) =>
        field.name !== place.table.name || place.table.parts.length === 0,
    )
    .map((field) => ({
      label: field.name === "services" ? "[[services]]" : `[${field.name}]`,
      kind: "table" as const,
      detail: field.name === "services" ? "a service" : "table",
      documentation: field.doc,
      replace: place.replace,
    }));
}

/** The values a setting takes. Empty when it takes any. */
export function valuesOf(
  setting: string,
  file: RbmFile,
  around: Around,
  entry: Entry | null,
): string[] {
  switch (setting) {
    case "restart":
      return RESTARTS;
    case "start":
    case "stop":
      return POLICIES;
    case "enable":
      return ["true", "false"];
    case "wanted_by":
      return TARGETS;
    case "shell":
      return SHELLS;
    case "source_scripts":
      return around.scripts ?? [];
    case "submodules":
      return around.submodules ?? [];
    case "requires": {
      // The other services of the file.
      const mine = file.services.find((service) => owns(service, entry))?.name
        ?.value?.text;
      return file.services.flatMap((service) => {
        const name = service.name?.value?.text;
        return name === undefined || name === null || name === mine
          ? []
          : [name];
      });
    }
    default:
      return [];
  }
}

/** What can be written at `at`. */
export function suggest(
  file: RbmFile,
  at: number,
  around: Around = {},
): Suggestion[] {
  const place = placeAt(file, at);
  if (place.header) return tablesAt(file, place);
  if (place.key) return settingsAt(file, place);
  // A boolean is written bare; everything else is a string, in quotes.
  return valuesOf(place.setting, file, around, place.entry).map((word) => ({
    label: word,
    kind: "value" as const,
    detail: "value",
    insert: place.setting === "enable" ? word : quote(word),
    replace: place.replace,
  }));
}

/** The strings a list says, when it is one of strings. */
export function listOf(value: Value | null | undefined): string[] {
  return value?.kind === "array"
    ? value.items.map((item) => scalar(item) ?? item.raw)
    : [];
}
