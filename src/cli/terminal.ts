/**
 * The integrated terminal, where a service is started, stopped, restarted and
 * its journal followed: rbm as at a terminal of the user's own, in the
 * workspace of the service, asking there for what it needs, the password of
 * sudo included. A service has a terminal of its own, and its journal one more.
 */

import * as vscode from "vscode";
import type { Rbm } from "./binary.ts";
import { type Use, lineOf, nameOf, shellWord } from "./line.ts";

/** How long a new terminal is given for its shell integration, which tells of the commands it runs; then the line is sent as typed. */
const PATIENCE = 3000;

/** The shell integration of a terminal just created, or nothing within the patience. */
function activated(
  terminal: vscode.Terminal,
): Promise<vscode.TerminalShellIntegration | null> {
  if (terminal.shellIntegration)
    return Promise.resolve(terminal.shellIntegration);
  return new Promise((resolve) => {
    const listening = vscode.window.onDidChangeTerminalShellIntegration(
      (change) => {
        if (change.terminal !== terminal) return;
        clearTimeout(timer);
        listening.dispose();
        resolve(change.shellIntegration);
      },
    );
    const timer = setTimeout(() => {
      listening.dispose();
      resolve(null);
    }, PATIENCE);
  });
}

/** Whether the shell of a terminal is in the directory of the service, as far as it says. */
function elsewhere(
  shell: vscode.TerminalShellIntegration,
  directory: string,
): boolean {
  const here = shell.cwd;
  return (
    here === undefined || here.scheme !== "file" || here.fsPath !== directory
  );
}

export class Terminals implements vscode.Disposable {
  /** The terminals that live, by what each is for: the actions on a service, or its journal. */
  private readonly living = new Map<string, vscode.Terminal>();
  /** What runs in them, by the execution: when it ends, the service is asked what it is doing again, and a journal is followed no more. */
  private readonly running = new Map<vscode.TerminalShellExecution, string>();
  /** The journals followed, by the service, until the viewer is quit. */
  private readonly following = new Map<string, vscode.TerminalShellExecution>();
  private readonly listening: vscode.Disposable[] = [];

  constructor(
    private readonly rbm: () => Rbm | null,
    private readonly lines: () => number,
    /** A command of the terminal ended: the services are asked what they are doing again. */
    private readonly ended: () => void,
  ) {
    this.listening.push(
      vscode.window.onDidEndTerminalShellExecution(({ execution }) => {
        const key = this.running.get(execution);
        if (key === undefined) return;
        this.running.delete(execution);
        if (this.following.get(key) === execution) this.following.delete(key);
        this.ended();
      }),
      vscode.window.onDidCloseTerminal((closed) => {
        for (const [key, terminal] of this.living)
          if (terminal === closed) {
            this.living.delete(key);
            this.following.delete(key);
          }
      }),
    );
  }

  dispose(): void {
    for (const one of this.listening) one.dispose();
  }

  /** Start, stop or restart a service in the terminal of the service, which is shown. */
  act = async (
    service: string,
    directory: string,
    action: "start" | "stop" | "restart",
  ): Promise<void> => this.in(service, directory, "act", [action, service]);

  /** The journal of a service, followed in a terminal of its own; the service is left as it is. Followed still, the terminal is shown again. */
  logs = async (service: string, directory: string): Promise<void> =>
    this.in(service, directory, "logs", [
      "logs",
      service,
      "--lines",
      String(this.lines()),
    ]);

  private async in(
    service: string,
    directory: string,
    use: Use,
    args: string[],
  ): Promise<void> {
    const rbm = this.rbm();
    if (!rbm) return;
    const key = `${use}\n${directory}\n${service}`;
    const known = this.living.get(key);
    if (known && this.following.has(key)) {
      known.show();
      return;
    }
    // Of a terminal without shell integration nothing is known of what runs in it: a journal goes to a new one.
    const reused =
      known !== undefined &&
      (known.shellIntegration !== undefined || use === "act")
        ? known
        : undefined;
    const terminal =
      reused ??
      vscode.window.createTerminal({
        name: nameOf(use, service),
        cwd: directory,
        iconPath: new vscode.ThemeIcon("rocket"),
      });
    this.living.set(key, terminal);
    terminal.show();
    // A new one is given time for its shell integration; a reused one is taken as it is.
    const integration = reused
      ? reused.shellIntegration
      : await activated(terminal);
    const line = lineOf(rbm, args);
    if (!integration) {
      // Sent as typed, in the workspace the terminal is in.
      terminal.sendText(line);
      this.ended();
      return;
    }
    // Where the shell was taken elsewhere, back into the workspace of the service.
    const execution = integration.executeCommand(
      elsewhere(integration, directory)
        ? `cd ${shellWord(directory)} && ${line}`
        : line,
    );
    this.running.set(execution, key);
    if (use === "logs") this.following.set(key, execution);
  }
}
