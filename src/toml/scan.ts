/**
 * A reader for TOML that reads on where a strict parser stops: what stands
 * where in a file, whatever else is wrong with it. An rbm.toml is edited while
 * it is half written, and the rules of rbm need only the shape of the file: the
 * tables, the settings, and the pairs of an inline table.
 *
 * Everything is located by offsets into the text.
 */

/** Where something stands: the offset of its first character, and one past its last. */
export interface Span {
  start: number;
  end: number;
}

/** One part of a key: `environment` in `environment.ROS_DOMAIN_ID`, or a key in quotes as one. */
export interface KeyPart extends Span {
  /** The key as TOML reads it, without quotes. */
  name: string;
}

export type ValueKind =
  | "string"
  | "integer"
  | "float"
  | "boolean"
  | "datetime"
  | "array"
  | "inline-table"
  | "other";

export interface Value extends Span {
  kind: ValueKind;
  /** As written, without the whitespace around it. */
  raw: string;
  /** Of a string: what it says, its escapes read. */
  text: string | null;
  /** Of an array: its elements. */
  items: Value[];
  /** Of an inline table: its settings. */
  pairs: Entry[];
}

/** A setting: a key, `=`, and a value, at the top of a table or inside an inline table. */
export interface Entry extends Span {
  /** The whole key, its dots included. */
  key: Span;
  parts: KeyPart[];
  /** The key as it reads, `options.Nice`. */
  name: string;
  /** Where `=` stands, or -1. */
  equals: number;
  value: Value | null;
  /** The comment at the end of the line. */
  comment: Span | null;
  /** The start of the line the key is on. */
  lineStart: number;
  /** The end of the last line the setting takes, its comment included. */
  lineEnd: number;
  /** What stands before the key on its line. */
  indent: string;
}

/** A table: the top of the file before the first header, and every `[name]` and `[[name]]` after it. */
export interface Table extends Span {
  /** `[name]` or `[[name]]` as written; nothing at the top of the file. */
  header: Span | null;
  /** The key between the brackets. */
  key: Span | null;
  parts: KeyPart[];
  /** The name between the brackets, its dots included; empty at the top of the file. */
  name: string;
  /** `[[name]]`. */
  array: boolean;
  entries: Entry[];
  /** The comment at the end of the header line. */
  comment: Span | null;
  /** The start of the line the header is on, or 0. */
  lineStart: number;
}

export interface Document {
  text: string;
  /** The offset at which each line starts. */
  lineStarts: number[];
  /** The top of the file first, then every table in the order of the text. */
  tables: Table[];
  /** Every comment, those at the end of a line too. */
  comments: Span[];
}

const SPACE = /[ \t]/;
/** The characters that end a part of a key. */
const KEY_EDGE = /[\s.,=#[\]{}]/;
/** The characters that end a value written without quotes. */
const VALUE_EDGE = /[\s,=#[\]{}]/;
/** A date or a time, as TOML writes them. */
const STAMP =
  /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:\d{2})?)?|^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?/;
const INTEGER =
  /^[+-]?(?:0x[0-9A-Fa-f_]+|0o[0-7_]+|0b[01_]+|[0-9](?:_?[0-9])*)$/;
const FLOAT =
  /^[+-]?(?:[0-9](?:_?[0-9])*)(?:\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/;
const ESCAPES: Record<string, string> = {
  b: "\b",
  t: "\t",
  n: "\n",
  f: "\f",
  r: "\r",
  '"': '"',
  "\\": "\\",
};

/** Reads one text. */
class Reader {
  private readonly text: string;
  private readonly doc: Document;
  /** Where the reader is. */
  private i = 0;
  private table: Table;

  constructor(text: string) {
    this.text = text;
    const lineStarts = [0];
    for (
      let at = text.indexOf("\n");
      at !== -1;
      at = text.indexOf("\n", at + 1)
    ) {
      lineStarts.push(at + 1);
    }
    this.doc = { text, lineStarts, tables: [], comments: [] };
    this.table = {
      start: 0,
      end: 0,
      header: null,
      key: null,
      parts: [],
      name: "",
      array: false,
      entries: [],
      comment: null,
      lineStart: 0,
    };
    this.doc.tables.push(this.table);
  }

  run(): Document {
    const { text } = this;
    while (this.i < text.length) {
      const c = text[this.i];
      if (c === "\n" || c === "\r" || c === "\uFEFF" || SPACE.test(c)) {
        this.i++;
      } else if (c === "#") {
        const end = this.lineEnd(this.i);
        this.doc.comments.push({ start: this.i, end });
        this.i = end + 1;
      } else if (c === "[") {
        this.header();
      } else {
        this.setting();
      }
    }
    return this.doc;
  }

  /** The end of the line `offset` is on, its line break and a `\r` before it left out. */
  private lineEnd(offset: number): number {
    const { text } = this;
    const newline = text.indexOf("\n", offset);
    const end = newline === -1 ? text.length : newline;
    return end > offset && text[end - 1] === "\r" ? end - 1 : end;
  }

  /** The start of the line `offset` is on. */
  private lineStart(offset: number): number {
    const newline = this.text.lastIndexOf("\n", offset - 1);
    return newline === -1 ? 0 : newline + 1;
  }

  /** Whitespace, line breaks and comments from `at` on. */
  private blank(at: number): number {
    const { text } = this;
    for (;;) {
      while (at < text.length && /\s/.test(text[at])) at++;
      if (text[at] !== "#") return at;
      at = this.lineEnd(at) + 1;
    }
  }

  /** Whitespace on a line, from `at` on. */
  private sides(at: number): number {
    while (SPACE.test(this.text[at] ?? "")) at++;
    return at;
  }

  /** A table header at the reader's position: the brackets, the key between them, and the rest of its line. */
  private header(): void {
    const { text } = this;
    const start = this.i;
    const array = text[start + 1] === "[";
    const key = this.key(start + (array ? 2 : 1));
    let at = this.sides(key.end);
    let end = at;
    if (text[at] === "]") {
      end = ++at;
      if (array && text[at] === "]") end = ++at;
    }
    at = this.sides(at);
    const comment =
      text[at] === "#" ? { start: at, end: this.lineEnd(at) } : null;
    if (comment) this.doc.comments.push(comment);
    const lineStart = this.lineStart(start);
    const lineEnd = this.lineEnd(start);
    const last = key.parts[key.parts.length - 1];
    const table: Table = {
      start: lineStart,
      end: lineEnd,
      header: { start, end },
      key: last ? { start: key.parts[0].start, end: last.end } : null,
      parts: key.parts,
      name: key.parts.map((part) => part.name).join("."),
      array,
      entries: [],
      comment,
      lineStart,
    };
    this.doc.tables.push(table);
    this.table = table;
    this.i = lineEnd + 1;
  }

  /** A setting at the reader's position, up to the end of its line. */
  private setting(): void {
    const { text } = this;
    const start = this.i;
    const lineStart = this.lineStart(start);
    const entry = this.pair(start);
    const lineEnd = this.lineEnd(entry.end);
    // With nothing after the `=` yet, the setting runs on to the end of its line: the cursor there is in its value.
    if (entry.equals !== -1 && entry.value === null) entry.end = lineEnd;
    const at = this.sides(entry.end);
    entry.lineStart = lineStart;
    entry.lineEnd = lineEnd;
    entry.indent = text.slice(lineStart, start);
    if (text[at] === "#") {
      entry.comment = { start: at, end: lineEnd };
      this.doc.comments.push(entry.comment);
    }
    this.table.entries.push(entry);
    this.table.end = lineEnd;
    this.i = lineEnd + 1;
  }

  /**
   * A key, `=` and a value from `at`: one setting, at the top of a table or
   * inside an inline table. The span runs from the key to the value.
   */
  private pair(at: number): Entry {
    const { text } = this;
    const key = this.key(at);
    const after = this.sides(key.end);
    const equals = text[after] === "=" ? after : -1;
    let value: Value | null = null;
    if (equals !== -1) {
      const first = this.sides(equals + 1);
      if (first < text.length && !/[\r\n#]/.test(text[first]))
        value = this.value(first);
    }
    const last = key.parts[key.parts.length - 1];
    const end = value ? value.end : key.end;
    return {
      start: at,
      end,
      key: { start: at, end: last ? last.end : at },
      parts: key.parts,
      name: key.parts.map((part) => part.name).join("."),
      equals,
      value,
      comment: null,
      lineStart: at,
      lineEnd: end,
      indent: "",
    };
  }

  /** A key from `at`: bare and quoted parts around dots. Where it ends, without the whitespace after it. */
  private key(at: number): { parts: KeyPart[]; end: number } {
    const { text } = this;
    const parts: KeyPart[] = [];
    let i = this.sides(at);
    for (;;) {
      const part = this.part(i);
      if (part) parts.push(part);
      const after = this.sides(part?.end ?? i);
      if (part && text[after] === ".") {
        i = this.sides(after + 1);
        continue;
      }
      return { parts, end: part ? part.end : after };
    }
  }

  /** One part of a key at `i`, or null where none starts. */
  private part(i: number): KeyPart | null {
    const { text } = this;
    const c = text[i];
    if (c === '"' || c === "'") {
      const string = this.string(i);
      return { start: i, end: string.end, name: string.text ?? string.raw };
    }
    if (c === undefined || KEY_EDGE.test(c)) return null;
    let end = i + 1;
    while (end < text.length && !KEY_EDGE.test(text[end])) end++;
    return { start: i, end, name: text.slice(i, end) };
  }

  /** A value at `i`. */
  private value(i: number): Value {
    const { text } = this;
    const c = text[i];
    if (c === '"' || c === "'") return this.string(i);
    if (c === "[") return this.array(i);
    if (c === "{") return this.inline(i);
    const stamp = STAMP.exec(text.slice(i, i + 40));
    if (stamp) return this.make(i, i + stamp[0].length, "datetime");
    let end = i;
    while (end < text.length && !VALUE_EDGE.test(text[end])) end++;
    return this.make(i, end, kindOf(text.slice(i, end)));
  }

  private make(start: number, end: number, kind: ValueKind): Value {
    return {
      start,
      end,
      kind,
      raw: this.text.slice(start, end),
      text: null,
      items: [],
      pairs: [],
    };
  }

  /** A string at `i`, on one line or on several. One that is not closed runs to the end of its line, or of the text. */
  private string(i: number): Value {
    const { text } = this;
    const quote = text[i];
    const triple = text.startsWith(quote.repeat(3), i);
    const width = triple ? 3 : 1;
    let body = i + width;
    let end = text.length;
    let closed = false;
    for (let at = body; at < text.length;) {
      const c = text[at];
      if (c === "\n" || c === "\r") {
        if (!triple) end = at;
        if (!triple) break;
        at++;
      } else if (c === "\\" && quote === '"') {
        at += 2;
      } else if (c !== quote) {
        at++;
      } else {
        const count = this.quotes(at);
        if (count >= width) {
          closed = true;
          end = at + count;
          break;
        }
        at += count;
      }
    }
    // Of a string on several lines, a line break right after the opening quotes is not part of it.
    const opening = /^\r?\n/.exec(text.slice(body, body + 2));
    if (triple && opening) body += opening[0].length;
    const inner = text.slice(body, closed ? end - width : end);
    return {
      ...this.make(i, end, "string"),
      text: quote === "'" ? inner : decode(inner),
    };
  }

  /** How many quotes stand in a row at `at`. */
  private quotes(at: number): number {
    let count = 0;
    while (count < 5 && this.text[at + count] === this.text[at]) count++;
    return count;
  }

  /** An array at `i`. */
  private array(i: number): Value {
    const { text } = this;
    const items: Value[] = [];
    let at = i + 1;
    for (;;) {
      at = this.blank(at);
      const c = text[at];
      if (c === undefined || c === "]") {
        if (c === "]") at++;
        break;
      }
      if (c === ",") {
        at++;
        continue;
      }
      const item = this.value(at);
      if (item.end === at) {
        at++;
        continue;
      }
      items.push(item);
      at = item.end;
    }
    return { ...this.make(i, at, "array"), items };
  }

  /** An inline table at `i`. */
  private inline(i: number): Value {
    const { text } = this;
    const pairs: Entry[] = [];
    let at = i + 1;
    for (;;) {
      at = this.blank(at);
      const c = text[at];
      if (c === undefined || c === "}") {
        if (c === "}") at++;
        break;
      }
      if (c === ",") {
        at++;
        continue;
      }
      const pair = this.pair(at);
      if (pair.end === at) {
        at++;
        continue;
      }
      pairs.push(pair);
      at = pair.end;
    }
    return { ...this.make(i, at, "inline-table"), pairs };
  }
}

/** What kind of value a bare word is. */
export function kindOf(word: string): ValueKind {
  if (word === "true" || word === "false") return "boolean";
  if (/^[+-]?(?:inf|nan)$/.test(word)) return "float";
  if (INTEGER.test(word)) return "integer";
  if (/[.eE]/.test(word) && FLOAT.test(word)) return "float";
  return "other";
}

/** A basic string without its quotes, its escapes read. */
export function decode(body: string): string {
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") {
      out += c;
      continue;
    }
    const rest = body.slice(i + 1);
    // A backslash at the end of a line takes the line break and the blank space after it along.
    const fold = /^[ \t]*(?:\r\n|[\r\n])[ \t\r\n]*/.exec(rest);
    if (fold) {
      i += fold[0].length;
      continue;
    }
    const d = rest[0];
    const hex = d === "u" ? 4 : d === "U" ? 8 : 0;
    if (hex) {
      const code = rest.slice(1, 1 + hex);
      const point = parseInt(code, 16);
      if (/^[0-9A-Fa-f]+$/.test(code) && point <= 0x10ffff) {
        out += String.fromCodePoint(point);
        i += 1 + hex;
        continue;
      }
    } else if (d !== undefined && d in ESCAPES) {
      out += ESCAPES[d];
      i++;
      continue;
    }
    out += c;
  }
  return out;
}

/** Reads `text`: its tables, their settings, and its comments. */
export function scan(text: string): Document {
  return new Reader(text).run();
}

/** The line `offset` is on. */
export function lineOf(doc: Document, offset: number): number {
  let low = 0;
  let high = doc.lineStarts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (doc.lineStarts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** The start and the end of a line, its line break left out. */
export function lineSpan(doc: Document, line: number): Span {
  const start = doc.lineStarts[line] ?? doc.text.length;
  const next = doc.lineStarts[line + 1] ?? doc.text.length + 1;
  const end = next > start && doc.text[next - 2] === "\r" ? next - 2 : next - 1;
  return { start, end: Math.max(start, end) };
}

/** The text of a line, its line break left out. */
export function lineText(doc: Document, line: number): string {
  const { start, end } = lineSpan(doc, line);
  return doc.text.slice(start, end);
}

/** The zero-based line and character of an offset. */
export function positionAt(
  doc: Document,
  offset: number,
): { line: number; character: number } {
  const line = lineOf(doc, offset);
  return { line, character: offset - doc.lineStarts[line] };
}

/** The table whose settings stand at `offset`: the last one with its header above. */
export function tableAt(doc: Document, offset: number): Table {
  let found = doc.tables[0];
  for (const table of doc.tables) {
    if (table.lineStart > offset) break;
    found = table;
  }
  return found;
}

/** The settings inside a value: the pairs of an inline table, or those of the inline tables of an array. */
export function pairsInside(value: Value | null | undefined): Entry[] {
  if (value?.kind === "inline-table") return value.pairs;
  if (value?.kind === "array")
    return value.items.flatMap((item) =>
      item.kind === "inline-table" ? item.pairs : [],
    );
  return [];
}

/** The settings that hold the one at `offset`, the outermost first; the last is the innermost. */
export function chainAt(entries: Entry[], offset: number): Entry[] {
  for (const entry of entries) {
    if (entry.start <= offset && offset <= entry.end) {
      return [entry, ...chainAt(pairsInside(entry.value), offset)];
    }
  }
  return [];
}

/** The setting that stands at `offset`, in a table or in an inline table. */
export function entryAt(entries: Entry[], offset: number): Entry | null {
  return chainAt(entries, offset).at(-1) ?? null;
}

/** The part of a key that stands at `offset`, an offset at the end of a part included: where the cursor rests after a word. */
export function partAt(entry: Entry, offset: number): KeyPart | null {
  return (
    entry.parts.find((part) => part.start <= offset && offset <= part.end) ??
    null
  );
}

/** What a value says when it is a string, a number or a boolean: the text rbm keeps of it. */
export function scalar(value: Value | null | undefined): string | null {
  if (!value) return null;
  if (value.kind === "string") return value.text;
  if (
    value.kind === "integer" ||
    value.kind === "float" ||
    value.kind === "boolean"
  )
    return value.raw;
  return null;
}

/** A string as TOML writes it, between quotes. */
export function quote(text: string): string {
  const escaped = text
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

/** A value as it is typed, as TOML writes it: an integer or a boolean as it is, a string in its quotes as typed, anything else in quotes. */
export function literal(text: string): string {
  if (
    /^[+-]?(?:0|[1-9](?:_?[0-9])*)$/.test(text) ||
    text === "true" ||
    text === "false"
  )
    return text;
  return stringLiteral(text);
}

/** A text as TOML writes a string: in its quotes as typed, when it is a string and nothing else on one line; in quotes of its own otherwise. */
export function stringLiteral(text: string): string {
  const value = scan(`v = ${text}\n`).tables[0]?.entries[0]?.value;
  return value?.kind === "string" &&
    value.start === 4 &&
    value.end === 4 + text.length &&
    !text.includes("\n")
    ? text
    : quote(text);
}

/** Whether a comment stands alone on its line. */
export function alone(doc: Document, comment: Span): boolean {
  return /^\s*$/.test(
    doc.text.slice(doc.lineStarts[lineOf(doc, comment.start)], comment.start),
  );
}
