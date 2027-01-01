/**
 * The buttons above the settings of an rbm.toml: what rbm can do with a
 * service as it is, a service's settings from a list, the defaults, and the
 * workspace the file is the root of.
 */

import * as vscode from "vscode";
import { shortName } from "../rbm/edit.ts";
import { type RbmFile, serviceLine } from "../rbm/file.ts";
import type { ServiceStatus } from "../rbm/json.ts";
import { type Action, actionsOf, stateWord } from "../rbm/state.ts";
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

/** What rbm does for a service, and what the button says of it. */
const BUTTONS: Record<Action, { title: string; tooltip: string }> = {
  start: { title: "$(debug-start) Start", tooltip: "rbm start" },
  stop: { title: "$(debug-stop) Stop", tooltip: "rbm stop" },
  restart: { title: "$(debug-restart) Restart", tooltip: "rbm restart" },
  logs: {
    title: "$(output) Logs",
    tooltip: "The journal of the service, followed as it grows",
  },
};

export class Lenses implements vscode.CodeLensProvider {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.emitter.event;

  constructor(
    private readonly installed: () => boolean,
    /** What systemd says of a service, by the file that declares it and its name; null where nothing was read. */
    private readonly state: (
      file: string,
      name: string,
    ) => ServiceStatus | null,
  ) {}

  /** Asks for the lenses again: rbm was installed, or went, or a service changed what it does. */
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
          "rbm apply: write the unit files, start the services, enable them on boot, restart those whose file changed, and wait for them to stay up and become healthy",
        ),
        lens(
          0,
          "$(tools) Build",
          "rbm.services.build",
          [],
          "rbm build: build the workspace, with colcon or with catkin as the workspace keeps it",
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
          "$(pulse) Doctor",
          "rbm.doctor",
          [],
          "rbm doctor: the machine and the file, checked, each line with what to do about it",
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
      const name = shortName(service);
      if (onDisk && name !== null) {
        const state = this.state(document.uri.path, name);
        // A unit that is not installed has nothing to start or to read: writing it is what it takes.
        if (state?.state === "missing")
          lenses.push(
            lens(
              line,
              "$(cloud-upload) Apply",
              "rbm.services.apply",
              [],
              "The unit is not installed: rbm apply writes it, starts the service and enables it on boot",
            ),
          );
        for (const action of actionsOf(state)) {
          const { title, tooltip } = BUTTONS[action];
          lenses.push(
            lens(
              line,
              title,
              `rbm.service.${action}`,
              [name],
              state ? `${tooltip}: ${name} is ${stateWord(state)}` : tooltip,
            ),
          );
        }
      }
      // A service is told by its line: one without a name has that to go by.
      lenses.push(
        lens(
          line,
          "$(ellipsis) More",
          "rbm.service.edit",
          [`service@${line}`],
          "The settings of the service from a list: its command, its variables, how it starts and stops, what makes it healthy, and the rest",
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
