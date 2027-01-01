/**
 * What is done to a workspace: its services applied, written out, taken
 * away, built, and what is left of files that are gone pruned.
 */

import * as vscode from "vscode";
import { type Outcome, refusal } from "../cli/run.ts";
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
      "Applied the services: unit files written, the services started and enabled on boot, restarted where their file changed, and waited for until each is up and healthy",
    );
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
    if (verb === "apply" && (await this.settled(outcome))) return;
    await report(outcome, verb, this.tools.log, done);
  }

  /**
   * `rbm apply` wrote and started everything, and a service did not stay up or
   * become healthy: rbm says each with a warning, then counts them in its
   * error and ends with 101. Said as that, with the first of them; false where
   * it is anything else.
   */
  private async settled(outcome: Outcome): Promise<boolean> {
    if (outcome.code !== 101) return false;
    const lines = refusal(outcome).split("\n");
    // What rbm ends with, as it counts them: `error: 1 service did not stay up`.
    const counted = lines.at(-1) ?? "";
    if (
      !/^error: \d+ services? did not (stay up|become healthy)(, \d+ services? did not (stay up|become healthy))?$/.test(
        counted,
      )
    )
      return false;
    const warnings = lines.filter((line) => line.startsWith("warning: "));
    const first =
      warnings[0]?.replace(/^warning: /, "") ?? counted.replace(/^error: /, "");
    const choice = await vscode.window.showWarningMessage(
      `rbm apply wrote and started the services, but ${first}${warnings.length > 1 ? ` — and ${warnings.length - 1} more in the Output` : ""}`,
      "Show Output",
    );
    if (choice) this.tools.log.show();
    return true;
  }
}
