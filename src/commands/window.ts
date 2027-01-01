/**
 * What the window shows: the view read again, an rbm.toml opened on a service, the Output of rbm, and the CLI installed on this machine.
 */

import * as vscode from "vscode";
import { homedir } from "node:os";
import type { Binary } from "../cli/binary.ts";
import { installRbm } from "../cli/install.ts";
import { type Outcome, ok } from "../cli/run.ts";
import { FILE } from "../rbm/family.ts";
import { pickWorkspace, ready, report, where } from "./common.ts";
import type { Tools } from "./tools.ts";
import type { Status } from "../view/status.ts";

export class Window {
  constructor(
    private readonly tools: Tools,
    private readonly status: Status,
    private readonly binary: Binary,
  ) {}

  /** The files and what the services are doing, read again now. */
  refresh = async (): Promise<void> => {
    await this.tools.tree.build();
    await this.status.refresh();
  };

  /** An rbm.toml, on the line of a service when one is named; where there is none, rbm init is offered. */
  openConfig = async (...args: unknown[]): Promise<void> => {
    const place = where(args);
    const directory =
      place.directory ?? (await pickWorkspace(this.tools.tree))?.directory;
    if (!directory) return;
    const file = vscode.Uri.file(`${directory}/${FILE}`);
    try {
      await vscode.workspace.fs.stat(file);
    } catch {
      void vscode.window
        .showInformationMessage(
          `No ${FILE} is in ${directory}.`,
          "Create one with rbm init",
        )
        .then((choice) => {
          if (choice)
            void vscode.commands.executeCommand("rbm.init", directory);
        });
      return;
    }
    const document = await vscode.workspace.openTextDocument(file);
    const line = place.line;
    await vscode.window.showTextDocument(
      document,
      line === undefined
        ? {}
        : { selection: new vscode.Range(line, 0, line, 0) },
    );
  };

  /** The log of every rbm command of this window. */
  showOutput = (): void => {
    this.tools.log.show();
  };

  /** The installer of the repository, for the whole system. */
  install = (): Promise<boolean> =>
    installRbm(this.tools.runner, this.binary, this.tools.log);

  /** `rbm upgrade`: the CLI on this machine, from its releases; the version is looked for again after it. */
  upgrade = async (): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const choice = await vscode.window.showWarningMessage(
      "Upgrade the rbm on this machine to its latest release?",
      { modal: true },
      "Upgrade",
    );
    if (choice !== "Upgrade") return;
    // The download and the write into the system take their time, and root.
    const outcome: Outcome = await this.tools.runner.run(["upgrade"], {
      cwd: homedir(),
      root: true,
      title: "rbm upgrade",
      timeout: 600_000,
    });
    if (ok(outcome)) await this.binary.refresh();
    await report(outcome, "upgrade", this.tools.log, "Upgraded rbm");
  };
}
