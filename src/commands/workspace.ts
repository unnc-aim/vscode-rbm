/**
 * What is done to a workspace: its services applied, updated, written out,
 * taken away, built, and what is left of files that are gone pruned.
 */

import * as vscode from "vscode";
import { named, report, ready, saved } from "./common.ts";
import type { Targets } from "./common.ts";
import type { Tools } from "./tools.ts";

/** The name of a directory, as a command says it. */
function called(directory: string): string {
  return (
    directory
      .split("/")
      .filter((part) => part !== "")
      .at(-1) ?? "/"
  );
}

export class WorkspaceCommands {
  constructor(
    private readonly tools: Tools,
    private readonly targets: Targets,
  ) {}

  apply = (...args: unknown[]): Promise<void> =>
    this.run(
      args,
      "apply",
      "Applied the services: unit files written, started and enabled on boot",
    );
  update = (...args: unknown[]): Promise<void> =>
    this.run(args, "update", "Updated the services");
  writeUnits = (...args: unknown[]): Promise<void> =>
    this.run(args, "install", "Wrote the unit files");

  /** `rbm uninstall` for a workspace, after a question: nothing of it runs after it. */
  uninstall = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (!directory) return;
    const choice = await vscode.window.showWarningMessage(
      `Stop, disable and remove the services of ${called(directory)}?`,
      { modal: true },
      "Uninstall",
    );
    if (choice !== "Uninstall") return;
    await this.run([directory], "uninstall", "Uninstalled the services");
  };

  /** `rbm prune` for a workspace, after a question: the units of files that are gone. */
  prune = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (!directory) return;
    const choice = await vscode.window.showWarningMessage(
      `Stop, disable and remove the units of ${called(directory)} whose rbm.toml is gone?`,
      { modal: true },
      "Prune",
    );
    if (choice !== "Prune") return;
    await this.run(
      [directory],
      "prune",
      "Pruned the units whose rbm.toml is gone",
    );
  };

  /** `rbm build`: the workspace, or the packages of one service. */
  build = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (!directory) return;
    const service = named(args, 1);
    await saved(directory);
    // A build is the user's own: it needs no root, and gets no password.
    const outcome = await this.tools.runner.run(
      service ? ["build", service] : ["build"],
      { cwd: directory, title: `rbm build in ${called(directory)}` },
    );
    await report(outcome, "build", this.tools.log, "Built the workspace");
  };

  /** A command of the workspace as a whole. */
  private async run(
    args: unknown[],
    verb: string,
    done: string,
  ): Promise<void> {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (!directory) return;
    await saved(directory);
    const outcome = await this.tools.runner.run([verb], {
      cwd: directory,
      root: true,
      title: `rbm ${verb} in ${called(directory)}`,
    });
    await report(outcome, verb, this.tools.log, done);
  }
}
