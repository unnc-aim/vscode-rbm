/**
 * What is wrong with an rbm.toml, said as rbm says it when it refuses the file,
 * and all of it at once where rbm stops at the first.
 */

import * as vscode from "vscode";
import { check } from "../rbm/check.ts";
import { managerOf } from "../rbm/schema.ts";
import { directoryOf, isConfig, model, rangeOf } from "./model.ts";

const DELAY = 200;

export class Diagnostics implements vscode.Disposable {
  private readonly collection =
    vscode.languages.createDiagnosticCollection("rbm");
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly listening: vscode.Disposable[] = [];

  constructor() {
    this.listening.push(
      vscode.workspace.onDidOpenTextDocument((document) => {
        if (isConfig(document)) this.inspect(document);
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (isConfig(event.document)) this.soon(event.document);
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        const timer = this.timers.get(document.uri.toString());
        if (timer) clearTimeout(timer);
        this.timers.delete(document.uri.toString());
        this.collection.delete(document.uri);
      }),
    );
    for (const document of vscode.workspace.textDocuments)
      this.inspect(document);
  }

  /** Looks at the document again, once the typing pauses. */
  private soon(document: vscode.TextDocument): void {
    const uri = document.uri.toString();
    const timer = this.timers.get(uri);
    if (timer) clearTimeout(timer);
    this.timers.set(
      uri,
      setTimeout(() => {
        this.timers.delete(uri);
        this.inspect(document);
      }, DELAY),
    );
  }

  private inspect(document: vscode.TextDocument): void {
    if (!isConfig(document)) return;
    const file = model(document);
    const findings = check(
      document.getText(),
      directoryOf(document) || ".",
      managerOf(process.platform),
    );
    this.collection.set(
      document.uri,
      findings.map((finding) => {
        const diagnostic = new vscode.Diagnostic(
          rangeOf(document, file, finding.span),
          finding.message,
          finding.severity === "warning"
            ? vscode.DiagnosticSeverity.Warning
            : vscode.DiagnosticSeverity.Error,
        );
        diagnostic.source = "rbm";
        diagnostic.code = finding.severity === "warning" ? "restart" : "config";
        return diagnostic;
      }),
    );
  }

  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.collection.dispose();
    this.listening.forEach((disposable) => disposable.dispose());
  }
}
