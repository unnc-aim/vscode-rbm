/**
 * What a word of an rbm.toml means, for the cursor resting on it.
 */

import * as vscode from "vscode";
import { hoverAt } from "../rbm/hover.ts";
import { isConfig, model, rangeOf } from "./model.ts";

export class Hover implements vscode.HoverProvider {
  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.Hover | undefined {
    if (!isConfig(document)) return undefined;
    const file = model(document);
    const info = hoverAt(file, document.offsetAt(position));
    if (!info) return undefined;
    return new vscode.Hover(
      new vscode.MarkdownString(info.markdown),
      rangeOf(document, file, info.span),
    );
  }
}
