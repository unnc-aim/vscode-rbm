/**
 * An rbm.toml as the extension reads it, once per version of the document: the
 * providers ask for it on every keystroke.
 */

import * as vscode from "vscode";
import { type RbmFile, read } from "../rbm/file.ts";
import type { Span } from "../toml/scan.ts";
import { positionAt } from "../toml/scan.ts";

/** The language the extension contributes. */
export const LANGUAGE = "rbm";

/** The name of the file of a workspace. */
export const FILE = "rbm.toml";

const models = new Map<string, { version: number; file: RbmFile }>();

/** The document as rbm reads it, whatever else is wrong with it. */
export function model(document: vscode.TextDocument): RbmFile {
  const uri = document.uri.toString();
  const known = models.get(uri);
  if (known && known.version === document.version) return known.file;
  const file = read(document.getText());
  models.set(uri, { version: document.version, file });
  return file;
}

/** Forgets a document that was closed. */
export function forget(document: vscode.TextDocument): void {
  models.delete(document.uri.toString());
}

/** The range of a span of the text of a document. */
export function rangeOf(
  document: vscode.TextDocument,
  file: RbmFile,
  span: Span,
): vscode.Range {
  const last = document.getText().length;
  const start = positionAt(file.doc, Math.min(span.start, last));
  const end = positionAt(
    file.doc,
    Math.max(span.start, Math.min(span.end, last)),
  );
  return new vscode.Range(start.line, start.character, end.line, end.character);
}

/** Whether a document is an rbm.toml of this workspace. */
export function isConfig(document: vscode.TextDocument): boolean {
  return document.languageId === LANGUAGE;
}

/** The directory a document is in, as a path; empty for one that is not on disk. */
export function directoryOf(document: vscode.TextDocument): string {
  if (document.uri.scheme !== "file") return "";
  const cut = document.uri.path.endsWith("/")
    ? document.uri.path.slice(0, -1)
    : document.uri.path;
  const at = cut.lastIndexOf("/");
  return at <= 0 ? "/" : cut.slice(0, at);
}
