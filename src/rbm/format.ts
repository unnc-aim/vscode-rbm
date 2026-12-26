/**
 * Formatting as rbm files want it: the settings that stand next to each other
 * get their `=` in one column, and the comments at the end of those lines in
 * one column too. Nothing else moves: an array or a string on several lines,
 * a comment, the order of the settings and the blank lines all stay as they
 * are written.
 */

import {
  type Document,
  type Entry,
  type Span,
  lineOf,
  scan,
} from "../toml/scan.ts";

/** A change to make: what `span` of the text becomes `text`. */
export interface Edit {
  span: Span;
  text: string;
}

export interface AlignOptions {
  align: boolean;
  alignComments: boolean;
}

/** The entries of `table` that start on line `line`. */
function entryOn(table: { entries: Entry[] }, line: number): Entry | null {
  return table.entries.find((entry) => entry.lineStart === line) ?? null;
}

/** Whether an entry is written on one line, with a value and a `=`. */
function singleLine(entry: Entry | null): entry is Entry {
  return (
    entry !== null &&
    entry.equals >= 0 &&
    entry.value !== null &&
    !entry.value.raw.includes("\n")
  );
}

/** The changes that line up one run of adjacent settings. */
function alignBlock(
  doc: Document,
  block: Entry[],
  options: AlignOptions,
): Edit[] {
  if (block.length < 2) return [];
  const { text } = doc;
  const edits: Edit[] = [];
  const replace = (start: number, end: number, by: string) => {
    if (text.slice(start, end) !== by)
      edits.push({ span: { start, end }, text: by });
  };
  // `=` one space after the longest key.
  const keyEnd = Math.max(
    ...block.map((entry) => entry.key.end - entry.lineStart),
  );
  // How far each value moves to the right.
  const move = new Map(
    block.map((entry) => [
      entry,
      keyEnd + 1 - (entry.equals - entry.lineStart),
    ]),
  );
  let commentAt = 0;
  if (options.alignComments) {
    for (const entry of block) {
      if (entry.comment && entry.value) {
        commentAt = Math.max(
          commentAt,
          entry.value.end - entry.lineStart + (move.get(entry) ?? 0) + 1,
        );
      }
    }
  }
  for (const entry of block) {
    if (!entry.value) continue;
    replace(
      entry.key.end,
      entry.equals,
      " ".repeat(keyEnd + 1 - (entry.key.end - entry.lineStart)),
    );
    replace(entry.equals + 1, entry.value.start, " ");
    if (options.alignComments && entry.comment) {
      const end = entry.value.end - entry.lineStart + (move.get(entry) ?? 0);
      replace(
        entry.value.end,
        entry.comment.start,
        " ".repeat(Math.max(1, commentAt - end)),
      );
    }
  }
  return edits;
}

/** The whitespace to change in `text` so that adjacent settings line up. */
export function alignEdits(text: string, options: AlignOptions): Edit[] {
  if (!options.align) return [];
  const doc = scan(text);
  const edits: Edit[] = [];
  for (const table of doc.tables) {
    if (table.end <= table.start) continue;
    const first = table.header ? lineOf(doc, table.header.start) + 1 : 0;
    const last = lineOf(doc, table.end - 1);
    let block: Entry[] = [];
    const flush = () => {
      edits.push(...alignBlock(doc, block, options));
      block = [];
    };
    for (let line = first; line <= last; line++) {
      const entry = entryOn(table, doc.lineStarts[line]);
      // A line that is not a setting on one line ends the run: a blank line, a comment, an array on several lines.
      if (!singleLine(entry)) {
        flush();
        continue;
      }
      block.push(entry);
    }
    flush();
  }
  return edits;
}
