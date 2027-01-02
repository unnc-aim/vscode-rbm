/**
 * What the window shows: the view read again, an rbm.toml opened on a service, the Output of rbm, the CLI installed on this machine, and a newer release of it offered.
 */

import * as vscode from "vscode";
import { homedir } from "node:os";
import type { Binary } from "../cli/binary.ts";
import { installRbm } from "../cli/install.ts";
import { type Outcome, ok, refusal } from "../cli/run.ts";
import { FILE } from "../rbm/family.ts";
import { planIn } from "../rbm/upgrade.ts";
import { pickWorkspace, ready, report, where } from "./common.ts";
import type { Tools } from "./tools.ts";
import type { Status } from "../view/status.ts";

/** What this machine remembers of a release put off: which, and when. */
const PUT_OFF = "upgrade.putOff";
/** A day, after which a release put off is offered again. */
const DAY = 24 * 60 * 60_000;
/** How long rbm may take to say whether a release is newer: it asks its index. */
const PATIENCE = 30_000;

export class Window {
  /** Whether a newer release is being looked for; one look at a time. */
  private looking = false;

  constructor(
    private readonly tools: Tools,
    private readonly status: Status,
    private readonly binary: Binary,
    /** What this machine remembers from one window to the next. */
    private readonly memory: vscode.Memento,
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
    await this.upgradeNow();
  };

  /**
   * Asks `rbm upgrade --dry-run` whether a release is newer than the rbm of this machine, and offers the upgrade where one is. A release put off is offered again a day later.
   */
  lookForNewer = async (): Promise<void> => {
    if (this.looking) return;
    this.looking = true;
    let outcome: Outcome;
    try {
      for (;;) {
        // Not in a workspace that is not trusted, where no rbm runs; nothing is said of it.
        if (!this.wanted()) return;
        const path = this.tools.binary()?.path;
        outcome = await this.tools.runner.ask(
          ["upgrade", "--dry-run"],
          homedir(),
          PATIENCE,
        );
        // rbm changed while it was asked: asked again as it is now.
        if (this.tools.binary()?.path === path) break;
      }
    } finally {
      this.looking = false;
    }
    // Switched off, or the workspace no longer trusted, while rbm was asked: nothing is said.
    if (!this.wanted()) return;
    await this.offer(outcome);
  };

  /** Whether the check is on, and the workspace trusted. */
  private wanted(): boolean {
    return (
      vscode.workspace.getConfiguration("rbm.upgrade").get("check", true) &&
      vscode.workspace.isTrusted
    );
  }

  /** Offers the upgrade rbm plans, unless this release was put off today; nothing is said where rbm plans none or could not tell. */
  private async offer(outcome: Outcome): Promise<void> {
    const plan =
      outcome.code === 0 ? planIn(`${outcome.out}\n${outcome.err}`) : null;
    if (!plan) {
      // Nothing to upgrade, or why rbm could not tell: a rbm from a package manager, an index not reached. The log has it.
      const last =
        outcome.err.trim().split("\n").at(-1) || "nothing to upgrade";
      if (outcome.code === 0)
        this.tools.log.debug(`rbm upgrade --dry-run: ${last}`);
      else
        this.tools.log.info(
          `rbm upgrade --dry-run did not tell: ${refusal(outcome)}`,
        );
      return;
    }
    const putOff = this.memory.get<{ release: string; at: number }>(PUT_OFF);
    if (putOff?.release === plan.to && Date.now() - putOff.at < DAY) {
      this.tools.log.debug(
        `rbm ${plan.to} was put off today: not offered again`,
      );
      return;
    }
    // Written before the question is asked, so that a second window does not ask too.
    await this.memory.update(PUT_OFF, { release: plan.to, at: Date.now() });
    const choice = await vscode.window.showInformationMessage(
      `rbm ${plan.from} is installed on this machine; ${plan.to} is the latest release.`,
      "Upgrade",
      "Later",
    );
    if (choice !== "Upgrade") return;
    // Forgotten, so that an upgrade that did not do is offered again.
    await this.memory.update(PUT_OFF, undefined);
    if (ready(this.tools.binary)) await this.upgradeNow();
  }

  /** `rbm upgrade` as it was asked for: the download and the write into the system take their time, and root. */
  private async upgradeNow(): Promise<void> {
    const outcome: Outcome = await this.tools.runner.run(["upgrade"], {
      cwd: homedir(),
      root: true,
      title: "rbm upgrade",
      timeout: 600_000,
    });
    if (ok(outcome)) await this.binary.refresh();
    await report(outcome, "upgrade", this.tools.log, "Upgraded rbm");
  }
}
