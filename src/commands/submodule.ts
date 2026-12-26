/**
 * The directories below a workspace that have an rbm.toml of their own:
 * registered in the file above, so that a command run there covers their
 * services too, or taken out of the list again.
 */

import * as vscode from "vscode";
import type { Outcome } from "../cli/run.ts";
import { type Node, relative } from "../rbm/family.ts";
import type { Machine } from "../providers/machine.ts";
import { report, ready, row, saved } from "./common.ts";
import type { Targets } from "./common.ts";
import type { Tools } from "./tools.ts";

export class Submodules {
  constructor(
    private readonly tools: Tools,
    private readonly targets: Targets,
    private readonly machine: Machine,
  ) {}

  /** `rbm submodule add`: a directory below that has an rbm.toml and is not registered yet. */
  register = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (!directory) return;
    const children = this.tools.tree.knows(directory)?.children ?? [];
    const registered = new Set(
      children.flatMap((child) => (child.entry === null ? [] : [child.entry])),
    );
    // What is below is read from the disk: the file may be newer than the view.
    const candidates = (await this.machine.workspaces(directory)).filter(
      (path) => !registered.has(path),
    );
    if (candidates.length === 0) {
      void vscode.window.showInformationMessage(
        `No directory below ${directory} has an rbm.toml that is not registered already.`,
      );
      return;
    }
    const picked = await vscode.window.showQuickPick(
      candidates.map((path) => ({
        label: path,
        detail: `${directory}/${path}/rbm.toml`,
      })),
      {
        title: "Register Submodule",
        placeHolder: "Which directories?",
        canPickMany: true,
      },
    );
    if (!picked?.length) return;
    await this.run(
      directory,
      ["submodule", "add", ...picked.map((one) => one.label)],
      "submodule add",
    );
  };

  /** `rbm submodule remove`: a directory out of the list; nothing is uninstalled. */
  unregister = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (!directory) return;
    const children = this.tools.tree.knows(directory)?.children ?? [];
    const entries = children.flatMap((child) =>
      child.entry === null ? [] : [child.entry],
    );
    if (entries.length === 0) {
      void vscode.window.showInformationMessage(
        `The rbm.toml of ${directory} registers no directory below it.`,
      );
      return;
    }
    const picked = await vscode.window.showQuickPick(
      entries.map((entry) => ({
        label: entry,
        detail: `${directory}/${entry}`,
      })),
      {
        title: "Unregister Submodule",
        placeHolder: "Which directories? Nothing is uninstalled.",
        canPickMany: true,
      },
    );
    if (!picked?.length) return;
    await this.run(
      directory,
      ["submodule", "remove", ...picked.map((one) => one.label)],
      "submodule remove",
    );
  };

  /** `rbm submodule add`, from the row of a workspace the file above does not register: that file takes it into its list. */
  registerHere = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const item = row(args);
    if (item?.kind !== "workspace" || item.node.entry !== null) return;
    const above = this.above(item.node);
    if (!above) return;
    await this.run(
      above.directory,
      ["submodule", "add", above.entry],
      "submodule add",
    );
  };

  /** `rbm submodule remove`, from the row of a registered workspace: the file above takes it out of its list; nothing is uninstalled. */
  unregisterHere = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const item = row(args);
    if (item?.kind !== "workspace" || item.node.entry === null) return;
    const above = this.above(item.node);
    if (!above) return;
    await this.run(
      above.directory,
      ["submodule", "remove", item.node.entry],
      "submodule remove",
    );
  };

  /** The workspace that holds `node`, and `node` as its file names it; null where none of the family reads. */
  private above(node: Node): { directory: string; entry: string } | null {
    const holder = this.tools.tree
      .walk()
      .find((one) => one.state === "workspace" && one.children.includes(node));
    const entry = holder ? relative(holder.directory, node.directory) : null;
    return holder && entry ? { directory: holder.directory, entry } : null;
  }

  private async run(
    directory: string,
    args: string[],
    verb: string,
  ): Promise<void> {
    await saved(directory);
    const outcome: Outcome = await this.tools.runner.run(args, {
      cwd: directory,
      title: `rbm ${verb}`,
    });
    await report(outcome, verb, this.tools.log);
  }
}
