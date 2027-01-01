/**
 * `rbm init` for a folder of the window that has no rbm.toml at or above it:
 * the example of rbm, the two demo nodes of ROS 2, or a short file.
 */

import * as vscode from "vscode";
import type { Outcome } from "../cli/run.ts";
import { FILE, above } from "../rbm/family.ts";
import { files } from "../view/files.ts";
import { report, ready, where } from "./common.ts";
import type { Tools } from "./tools.ts";

/** The directory a picked item stands for. */
interface Folder extends vscode.QuickPickItem {
  directory: string;
}

/** What `rbm init` writes into the file: by the flags it is given. */
interface Kind extends vscode.QuickPickItem {
  flags: string[];
}

const KINDS: Kind[] = [
  {
    label: "$(note) The example of rbm",
    description: "the sections of the file, with an example service",
    flags: [],
  },
  {
    label: "$(rocket) The two demo nodes of ROS 2",
    description: "talker and listener, as ros2 launch demo_nodes_cpp runs them",
    flags: ["--demo"],
  },
  {
    label: "$(file) A short file",
    description: "one example service and the sections, nothing else",
    flags: ["--minimal"],
  },
];

/** What goes into the file, picked; undefined when the question was left. */
function kind(): Thenable<Kind | undefined> {
  return vscode.window.showQuickPick(KINDS, {
    title: "Create rbm.toml",
    placeHolder: "What goes into the file?",
  });
}

export class Init {
  constructor(private readonly tools: Tools) {}

  create = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const told = where(args).directory;
    const folders = told
      ? [told]
      : (vscode.workspace.workspaceFolders ?? []).map(
          (folder) => folder.uri.path,
        );
    if (folders.length === 0) {
      void vscode.window.showInformationMessage(
        "Open a folder first: rbm init writes the rbm.toml of a workspace.",
      );
      return;
    }
    // A folder that has an rbm.toml above it is in a workspace already.
    const free: Folder[] = [];
    for (const directory of folders) {
      const higher = await above(directory, files);
      if (higher.length === 0)
        free.push({
          label:
            directory
              .split("/")
              .filter((part) => part !== "")
              .at(-1) ?? directory,
          description: directory,
          directory,
        });
      else
        void vscode.window.showInformationMessage(
          `${directory} is in the workspace of ${higher[0]} already.`,
        );
    }
    if (free.length === 0) return;
    const picked =
      free.length === 1
        ? free[0]
        : await vscode.window.showQuickPick(free, {
            title: "Create rbm.toml",
            placeHolder: "In which folder?",
          });
    if (!picked) return;
    const chosen = await kind();
    if (!chosen) return;
    const directory = picked.directory;
    const outcome: Outcome = await this.tools.runner.run(
      ["init", ...chosen.flags],
      {
        cwd: directory,
        title: `rbm init in ${picked.label}`,
      },
    );
    if (outcome.code === 0) {
      await this.open(directory);
      return;
    }
    if (!/exists|already/.test(outcome.err)) {
      await report(outcome, "init", this.tools.log);
      return;
    }
    // A file is there already: it is written anew only when that is said.
    const choice = await vscode.window.showWarningMessage(
      `${directory}/${FILE} is there already. Write it anew, with ${chosen.label.replace(/^\$\([^)]*\) /, "").toLowerCase()}?`,
      { modal: true },
      "Write Anew",
    );
    if (choice !== "Write Anew") return;
    const again: Outcome = await this.tools.runner.run(
      ["init", ...chosen.flags, "--force"],
      {
        cwd: directory,
        title: `rbm init in ${picked.label}`,
      },
    );
    if (again.code === 0) await this.open(directory);
    else await report(again, "init", this.tools.log);
  };

  private async open(directory: string): Promise<void> {
    const document = await vscode.workspace.openTextDocument(
      vscode.Uri.file(`${directory}/${FILE}`),
    );
    await vscode.window.showTextDocument(document);
  }
}
