/**
 * `rbm set wsl`: systemd on in WSL, written into /etc/wsl.conf, which needs
 * the password; WSL has to be restarted for it.
 */

import { homedir } from "node:os";
import * as vscode from "vscode";
import { type Outcome } from "../cli/run.ts";
import { report, ready } from "./common.ts";
import type { Tools } from "./tools.ts";

export class Wsl {
  constructor(private readonly tools: Tools) {}

  turnOn = async (): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const choice = await vscode.window.showWarningMessage(
      "Turn systemd on in WSL? It is written into /etc/wsl.conf, and WSL is restarted for it.",
      { modal: true },
      "Turn On",
    );
    if (choice !== "Turn On") return;
    const outcome: Outcome = await this.tools.runner.run(["set", "wsl"], {
      cwd: homedir(),
      root: true,
      title: "rbm set wsl",
    });
    await report(
      outcome,
      "set wsl",
      this.tools.log,
      "systemd is on in WSL: restart WSL for it",
    );
  };
}
