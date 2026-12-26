/**
 * The outline of an rbm.toml, for the Outline view and the breadcrumbs, and
 * what folds away.
 */

import * as vscode from "vscode";
import { type Outline, foldsOf, outlineOf } from "../rbm/outline.ts";
import { type RbmFile } from "../rbm/file.ts";
import { type Span, lineOf } from "../toml/scan.ts";
import { isConfig, model } from "./model.ts";

const KIND: Record<Outline["kind"], vscode.SymbolKind> = {
  table: vscode.SymbolKind.Namespace,
  service: vscode.SymbolKind.Class,
  setting: vscode.SymbolKind.Field,
  list: vscode.SymbolKind.Array,
};

export class OutlineView
  implements vscode.DocumentSymbolProvider, vscode.FoldingRangeProvider
{
  provideDocumentSymbols(
    document: vscode.TextDocument,
  ): vscode.DocumentSymbol[] | undefined {
    if (!isConfig(document)) return undefined;
    const file = model(document);
    const text = document.getText();
    // The lines a span takes, from the first to the last.
    const lines = (span: Span): vscode.Range => {
      const first = lineOf(file.doc, Math.min(span.start, text.length));
      const last = lineOf(
        file.doc,
        Math.max(span.start, Math.min(span.end, text.length)),
      );
      const width = (line: number): number =>
        Math.max(
          0,
          (file.doc.lineStarts[line + 1] ?? text.length + 1) -
            1 -
            file.doc.lineStarts[line],
        );
      return new vscode.Range(first, 0, last, width(last));
    };
    const walk = (outlines: Outline[]): vscode.DocumentSymbol[] =>
      outlines.map((outline) => {
        const range = lines(outline.span);
        const selection = lines(outline.selection);
        const item = new vscode.DocumentSymbol(
          outline.name,
          outline.detail,
          KIND[outline.kind],
          range,
          range.contains(selection) ? selection : range,
        );
        item.children = walk(outline.children);
        return item;
      });
    return walk(outlineOf(file));
  }

  provideFoldingRanges(
    document: vscode.TextDocument,
  ): vscode.FoldingRange[] | undefined {
    if (!isConfig(document)) return undefined;
    const file: RbmFile = model(document);
    return foldsOf(file.doc).map((fold) =>
      fold.kind === "comment"
        ? new vscode.FoldingRange(
            fold.start,
            fold.end,
            vscode.FoldingRangeKind.Comment,
          )
        : new vscode.FoldingRange(fold.start, fold.end),
    );
  }
}
