/**
 * The buttons above the settings of an rbm.toml: what rbm can do with a
 * service, with the defaults, and with the workspace the file is the root of.
 */

import * as vscode from "vscode";
import { shortName } from "../rbm/edit.ts";
import { type RbmFile, serviceLine } from "../rbm/file.ts";
import { lineOf } from "../toml/scan.ts";
import { isConfig, model } from "./model.ts";

/** A whole line, where a button goes. */
function at(
  document: vscode.TextDocument,
  file: RbmFile,
  offset: number,
): vscode.Range {
  const line = lineOf(file.doc, offset);
  return new vscode.Range(line, 0, line, document.lineAt(line).text.length);
}

export class Lenses implements vscode.CodeLensProvider {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.emitter.event;

  constructor(private readonly installed: () => boolean) {}

  /** Asks for the lenses again: rbm was installed, or went. */
  refresh(): void {
    this.emitter.fire();
  }

  provideCodeLenses(
    document: vscode.TextDocument,
  ): vscode.CodeLens[] | undefined {
    if (!isConfig(document)) return undefined;
    if (
      !vscode.workspace
        .getConfiguration("rbm.codeLens", document.uri)
        .get("enabled", true)
    )
      return [];
    const file = model(document);
    // A file that is not on disk is not a workspace yet: nothing runs from it.
    const onDisk = document.uri.scheme === "file";
    const lens = (
      line: number,
      title: string,
      command: string,
      args: string[] = [],
      tooltip?: string,
    ): vscode.CodeLens => {
      const target: vscode.Command = {
        title,
        command,
        arguments: [document.uri.toString(), ...args],
      };
      if (tooltip) target.tooltip = tooltip;
      return new vscode.CodeLens(
        at(document, file, file.doc.lineStarts[line]),
        target,
      );
    };
    const lenses: vscode.CodeLens[] = [];
    if (!this.installed()) {
      lenses.push(
        lens(
          0,
          "$(cloud-download) Install rbm",
          "rbm.install",
          [],
          "This machine has no rbm; the extension runs the CLI and does not ship it.",
        ),
      );
      return lenses;
    }
    if (onDisk) {
      lenses.push(
        lens(
          0,
          "$(cloud-upload) Apply",
          "rbm.services.apply",
          [],
          "rbm apply: write the unit files, start the services, enable them on boot",
        ),
        lens(
          0,
          "$(refresh) Update",
          "rbm.services.update",
          [],
          "rbm update: stop the services, drop what the file no longer has, start the rest",
        ),
        lens(
          0,
          "$(tools) Build",
          "rbm.services.build",
          [],
          "rbm build: build the workspace with colcon",
        ),
        lens(
          0,
          "$(list-tree) Status",
          "rbm.services.focus",
          [],
          "What the services are doing, in the RBM Services view",
        ),
        lens(
          0,
          "$(add) Service",
          "rbm.add",
          [],
          "Add a service: pick a package of the workspace and how to run it",
        ),
      );
    }
    for (const service of file.services) {
      const line = serviceLine(file, service);
      if (onDisk) {
        const name = shortName(service);
        if (name !== null) {
          lenses.push(
            lens(
              line,
              "$(debug-start) Start",
              "rbm.service.start",
              [name],
              "rbm start",
            ),
            lens(
              line,
              "$(debug-stop) Stop",
              "rbm.service.stop",
              [name],
              "rbm stop",
            ),
            lens(
              line,
              "$(debug-restart) Restart",
              "rbm.service.restart",
              [name],
              "rbm restart",
            ),
            lens(
              line,
              "$(output) Logs",
              "rbm.service.logs",
              [name],
              "The journal of the service, followed as it grows",
            ),
          );
        }
      }
      // A service is told by its line: one without a name has that to go by.
      lenses.push(
        lens(
          line,
          "$(add) Environment",
          "rbm.environment.add",
          [`service@${line}`],
          "Add a variable to the environment of the service",
        ),
      );
    }
    if (file.defaults) {
      lenses.push(
        lens(
          lineOf(file.doc, file.defaults.span.start),
          "$(add) Environment",
          "rbm.environment.add",
          ["default"],
          "Add a variable for every service",
        ),
      );
    }
    return lenses;
  }
}
