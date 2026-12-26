/**
 * What can be written where the cursor is: the settings a table takes, the
 * values a setting takes, the tables of the file, and the names of services.
 */

import * as vscode from "vscode";
import {
  type Around as Facts,
  type Suggestion,
  placeAt,
  suggest,
} from "../rbm/complete.ts";
import { directoryPath, type Machine } from "./machine.ts";
import { isConfig, model, rangeOf } from "./model.ts";

const KIND: Record<Suggestion["kind"], vscode.CompletionItemKind> = {
  setting: vscode.CompletionItemKind.Property,
  value: vscode.CompletionItemKind.EnumMember,
  table: vscode.CompletionItemKind.Struct,
  variable: vscode.CompletionItemKind.Variable,
};

/** Typing one of these asks what can come next. */
export const TRIGGERS = [".", "[", "=", '"', "/"];

export class Completion implements vscode.CompletionItemProvider {
  constructor(private readonly machine: Machine) {}

  async provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): Promise<vscode.CompletionItem[] | undefined> {
    if (!isConfig(document)) return undefined;
    const file = model(document);
    const at = document.offsetAt(position);
    const place = placeAt(file, at);
    // The lists of the machine are read only where a setting takes one.
    const facts: Facts = {};
    if (place.setting === "source_scripts")
      facts.scripts = await this.machine.scripts(document.uri);
    if (place.setting === "submodules")
      facts.submodules = await this.machine.workspaces(
        directoryPath(document.uri.path),
      );
    const suggestions = suggest(file, at, facts);
    return suggestions.map((suggestion) => {
      const item = new vscode.CompletionItem(
        suggestion.label,
        KIND[suggestion.kind],
      );
      if (suggestion.detail !== undefined) item.detail = suggestion.detail;
      if (suggestion.documentation)
        item.documentation = new vscode.MarkdownString(
          suggestion.documentation,
        );
      // A snippet goes in as one; the label alone otherwise.
      if (
        suggestion.insert !== undefined &&
        suggestion.insert !== suggestion.label
      )
        item.insertText = new vscode.SnippetString(suggestion.insert);
      if (suggestion.replace.start < suggestion.replace.end)
        item.range = rangeOf(document, file, suggestion.replace);
      return item;
    });
  }
}
