/**
 * An rbm.toml as rbm reads it: its services, what each one says, and the
 * defaults. On top of the reader of TOML, and of the same mind: whatever is
 * wrong with the file is for the diagnostics to say.
 */

import {
  type Document,
  type Entry,
  type Span,
  type Table,
  type Value,
  lineOf,
  scalar,
  scan,
} from "../toml/scan.ts";

/** A part of a path and where it is written. */
export interface Part {
  name: string;
  span: Span;
}

/** A setting or a table as its path names it: `default` → `restart`. */
export interface Leaf {
  path: string[];
  /** Where each part of the path is written. */
  parts: Part[];
  /** The last part of the path. */
  key: Span;
  /** From the key to the value; of a table, its header. */
  span: Span;
  /** A table header, which is a table by itself. */
  table: boolean;
  /** `[[name]]`. */
  array: boolean;
  entry: Entry | null;
  value: Value | null;
}

/** Settings with somewhere to add one: a table, or an inline table. */
export interface Scope {
  entries: Entry[];
  /** The name of the table, `default.environment`; the name of what an inline table is the value of; nothing at the top of the file. */
  name: string;
  /** The header of a table, or the whole of an inline table. */
  span: Span;
  /** `[name]` or `[[name]]`, for a table that has one. */
  header: Span | null;
  /** The end of the last line of the scope: after it a new setting goes. */
  end: number;
  /** An inline table `{ … }`: its value. Null for a table with a header. */
  inline: boolean;
  value: Value | null;
  /** The indentation of the settings as they are written. */
  indent: string;
  /** The parts of the header after the table's own name, for `[services.environment]`: `environment`. */
  above: Part[];
}

export interface Service {
  /** Its `[[services]]` table, or its inline table in a list. */
  scope: Scope;
  /** The tables under its header, `[services.environment]` and the like, which TOML reads as the service's. */
  extra: Scope[];
  /** The paths under the service: `environment` → `ROS_DOMAIN_ID`. */
  leaves: Leaf[];
  /** `[services.environment]`, when the last service has one. */
  environmentTable: Scope | null;
  name: Entry | null;
  command: Entry | null;
}

/** The scopes a service is written in: its own, and the tables under it. */
export function scopesOf(service: Service): Scope[] {
  return [service.scope, ...service.extra];
}

/** Whether `entry` is written in a service: in its table, or in one under it. */
export function owns(service: Service, entry: Entry | null): boolean {
  return (
    entry !== null &&
    scopesOf(service).some((scope) => scope.entries.includes(entry))
  );
}

/** The scopes `[default]` is written in: the table, and `[default.environment]` when the variables have one of their own. */
export function defaultScopes(file: RbmFile): Scope[] {
  return [file.defaults, file.environmentTable].filter(
    (scope) => scope !== null,
  );
}

export interface RbmFile {
  text: string;
  doc: Document;
  /** The paths from the top of the file: a dotted key, an inline table, a table header. */
  leaves: Leaf[];
  /** The tables by name, the last one of a name. */
  tables: Map<string, Table>;
  services: Service[];
  /** `[default]`, when the file has one. */
  defaults: Scope | null;
  /** `[systemd]`, when the file has one. */
  systemd: Scope | null;
  /** `[default.environment]`, when the variables are written in a table of their own. */
  environmentTable: Scope | null;
  /** Whether a variable is written as `environment.KEY = value` anywhere in the file. */
  dottedEnvironment: boolean;
}

/** Every path under `above` that a value stands at: an inline table stands for its pairs too. */
export function leavesOf(entries: Entry[], above: Part[] = []): Leaf[] {
  const out: Leaf[] = [];
  for (const entry of entries) {
    const parts = [
      ...above,
      ...entry.parts.map((part) => ({
        name: part.name,
        span: { start: part.start, end: part.end },
      })),
    ];
    const last = parts[parts.length - 1];
    out.push({
      path: parts.map((part) => part.name),
      parts,
      key: last ? last.span : entry.key,
      span: { start: entry.start, end: entry.end },
      table: false,
      array: false,
      entry,
      value: entry.value,
    });
    if (entry.value?.kind === "inline-table")
      out.push(...leavesOf(entry.value.pairs, parts));
  }
  return out;
}

/** A table as a scope. */
export function scopeOfTable(table: Table): Scope {
  const last = table.entries[table.entries.length - 1];
  return {
    entries: table.entries,
    name: table.name,
    span: table.header ?? { start: table.start, end: table.start },
    header: table.header,
    end: table.end,
    inline: false,
    value: null,
    indent: last?.indent ?? "",
    above: table.parts.slice(1).map((part) => ({
      name: part.name,
      span: { start: part.start, end: part.end },
    })),
  };
}

/** An inline table as a scope, the value of `name`. */
export function scopeOfInline(value: Value, name = ""): Scope {
  return {
    entries: value.pairs,
    name,
    span: { start: value.start, end: value.end },
    header: null,
    end: value.end,
    inline: true,
    value,
    indent: "",
    above: [],
  };
}

/** The leaf at a path, when the path is written as one. */
export function at(leaves: Leaf[], path: string[]): Leaf | undefined {
  return leaves.find(
    (leaf) =>
      leaf.path.length === path.length &&
      path.every((part, i) => part === leaf.path[i]),
  );
}

/** What stands under `prefix`, by the name that follows: the members of what `prefix` names. */
export function under(leaves: Leaf[], prefix: string[]): Map<string, Leaf[]> {
  const out = new Map<string, Leaf[]>();
  for (const leaf of leaves) {
    if (leaf.path.length <= prefix.length) continue;
    if (!prefix.every((part, i) => part === leaf.path[i])) continue;
    const name = leaf.path[prefix.length];
    const group = out.get(name) ?? [];
    group.push(leaf);
    out.set(name, group);
  }
  return out;
}

/** The setting `name` of a scope's leaves, written as one setting. */
export function setting(leaves: Leaf[], name: string): Leaf | undefined {
  return leaves.find(
    (leaf) => leaf.path.length === 1 && leaf.path[0] === name && !leaf.table,
  );
}

/** The names in a list of strings, as `requires` and `submodules` are. */
export function stringsOf(value: Value | null | undefined): string[] {
  return value?.kind === "array"
    ? value.items.map((item) => scalar(item) ?? item.raw)
    : [];
}

function tableLeaf(table: Table): Leaf | null {
  const last = table.parts[table.parts.length - 1];
  if (!table.header || !last) return null;
  const parts = table.parts.map((part) => ({
    name: part.name,
    span: { start: part.start, end: part.end },
  }));
  return {
    path: parts.map((part) => part.name),
    parts,
    key: parts[parts.length - 1].span,
    span: { start: table.header.start, end: table.header.end },
    table: true,
    array: table.array,
    entry: null,
    value: null,
  };
}

/** A service from its scopes: its own first, then the tables under it. */
function from(scopes: Scope[]): Service {
  const leaves = scopes.flatMap((scope) =>
    leavesOf(scope.entries, scope.above),
  );
  return {
    scope: scopes[0],
    extra: scopes.slice(1),
    leaves,
    environmentTable:
      scopes.slice(1).find((scope) => scope.name === "services.environment") ??
      null,
    name: setting(leaves, "name")?.entry ?? null,
    command: setting(leaves, "command")?.entry ?? null,
  };
}

/** Reads an rbm.toml. */
export function read(text: string): RbmFile {
  const doc = scan(text);
  const root = doc.tables[0];
  const leaves = leavesOf(root.entries);
  const tables = new Map<string, Table>();

  // A service is a `[[services]]` table, or an inline table in a list at the top of the file, which comes first.
  const scopes: Scope[][] = [];
  const list = setting(leaves, "services");
  for (const item of list?.value?.kind === "array" ? list.value.items : []) {
    if (item.kind === "inline-table")
      scopes.push([scopeOfInline(item, "services")]);
  }
  for (const table of doc.tables) {
    if (table.name === "services" && table.array)
      scopes.push([scopeOfTable(table)]);
  }

  for (const table of doc.tables.slice(1)) {
    // The settings of a `[[services]]` table are those of its service; a table under it, `[services.environment]`, is the last service's too.
    const service = scopes[scopes.length - 1];
    if (table.name === "services" && table.array) continue;
    if (!table.array && table.name.startsWith("services.") && service) {
      service.push(scopeOfTable(table));
      continue;
    }
    const leaf = tableLeaf(table);
    if (leaf) leaves.push(leaf);
    leaves.push(...leavesOf(table.entries, leaf?.parts));
    tables.set(table.name, table);
  }
  const services = scopes.map(from);

  const tableOf = (name: string): Scope | null => {
    const table = tables.get(name);
    return table ? scopeOfTable(table) : null;
  };
  const dotted = (entries: Entry[]): boolean =>
    entries.some(
      (entry) =>
        (entry.parts.length > 1 &&
          entry.parts[entry.parts.length - 2].name === "environment") ||
        (entry.value?.kind === "inline-table" && dotted(entry.value.pairs)),
    );
  const written = [scopeOfTable(root), ...services.flatMap(scopesOf)];
  return {
    text,
    doc,
    leaves,
    tables,
    services,
    // `[default.environment]` on its own makes `[default]`, as TOML reads it.
    environmentTable: tableOf("default.environment"),
    defaults: tableOf("default") ?? tableOf("default.environment"),
    systemd: tableOf("systemd"),
    dottedEnvironment: written.some((scope) => dotted(scope.entries)),
  };
}

/** The line a service is declared on: that of its name, or of its header. */
export function serviceLine(file: RbmFile, service: Service): number {
  const offset =
    service.name?.key.start ??
    service.scope.header?.start ??
    service.scope.entries[0]?.start ??
    0;
  return lineOf(file.doc, offset);
}
