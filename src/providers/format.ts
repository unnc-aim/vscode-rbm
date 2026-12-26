/**
 * Formatting an rbm.toml: the `=` of neighboring settings in one column, and
 * nothing else touched.
 */

import * as vscode from "vscode";
import { alignEdits } from "../rbm/format.ts";
import { type RbmFile } from "../rbm/file.ts";
import { type Span } from "../toml/scan.ts";
import { isConfig, model, rangeOf } from "./model.ts";

export class Format
  implements
    vscode.DocumentFormattingEditProvider,
    vscode.DocumentRangeFormattingEditProvider
{
  provideDocumentFormattingEdits(
    document: vscode.TextDocument,
  ): vscode.TextEdit[] | undefined {
    if (!isConfig(document)) return undefined;
    return this.edits(document, null);
  }

  provideDocumentRangeFormattingEdits(
    document: vscode.TextDocument,
    range: vscode.Range,
  ): vscode.TextEdit[] | undefined {
    if (!isConfig(document)) return undefined;
    // Only whole settings inside the range are aligned; one that begins before it stays.
    return this.edits(document, range);
  }

  private edits(
    document: vscode.TextDocument,
    range: vscode.Range | null,
  ): vscode.TextEdit[] {
    const settings = vscode.workspace.getConfiguration(
      "rbm.format",
      document.uri,
    );
    const file: RbmFile = model(document);
    const inside = (span: Span): boolean => {
      if (!range) return true;
      const whole = document.lineAt(document.positionAt(span.start).line).range;
      return range.contains(whole);
    };
    return alignEdits(document.getText(), {
      align: settings.get("align", true),
      alignComments: settings.get("alignComments", true),
    })
      .filter((edit) => inside(edit.span))
      .map(
        (edit) =>
          new vscode.TextEdit(rangeOf(document, file, edit.span), edit.text),
      );
  }
}
