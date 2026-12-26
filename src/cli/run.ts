/**
 * Running rbm where the user can see what it does: its output in the RBM log, a
 * notification while a command takes its time, and the password sudo asks for,
 * typed once into a box and kept in the memory of this window alone.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { createInterface } from "node:readline";
import * as vscode from "vscode";
import type { Rbm } from "./binary.ts";

export interface ProcessOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** The line that goes in on stdin before it closes; nothing by default. */
  input?: string;
  /** A notification with this title while the program runs. */
  title?: string;
  cancellable?: boolean;
  /** Called with every line as it comes. */
  listen?: (line: string, stream: "out" | "err") => void;
  /** Nothing goes to the log. */
  quiet?: boolean;
  /** After this many milliseconds the program is killed. */
  timeout?: number;
  /** Cancelling this kills the program, as the button of the notification does. */
  token?: vscode.CancellationToken;
}

export interface Outcome {
  /** The exit code; null where the program could not run or was killed. */
  code: number | null;
  out: string;
  err: string;
}

/** Whether a program ended well. */
export function ok(outcome: Outcome): boolean {
  return outcome.code === 0;
}

/** What rbm said was wrong, in its own words: its error lines, or all it wrote. */
export function refusal(outcome: Outcome): string {
  const lines = outcome.err
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const errors = lines.filter((line) => /^(error|warning):/.test(line));
  return (
    (errors.length > 0 ? errors : lines).join("\n") ||
    `exit code ${outcome.code ?? "none"}`
  );
}

/**
 * What sudo calls for a password. It leaves a mark, so the extension knows that
 * it asked, and says what it is given through the environment: the password is
 * never in a file.
 */
const HELPER = `#!/bin/sh
: > "$(dirname "$0")/asked"
[ -n "$RBM_SUDO_PASSWORD" ] && printf '%s\\n' "$RBM_SUDO_PASSWORD" || exit 255
`;

/** A token nothing cancels, for a program that runs without a notification. */
const NEVER = new vscode.CancellationTokenSource().token;

/** How long a cancelled program is given to end before it is made to. */
const GRACE = 5000;

/** The helper and its mark, in a directory only this user reads. */
class AskPass {
  private directory: string | null = null;

  /** The helper for the environment, the mark of the last run taken away. */
  prepare(): string {
    if (!this.directory) {
      this.directory = mkdtempSync(path.join(tmpdir(), "rbm-vscode-"));
      writeFileSync(path.join(this.directory, "askpass.sh"), HELPER, {
        mode: 0o700,
      });
    }
    rmSync(path.join(this.directory, "asked"), { force: true });
    return path.join(this.directory, "askpass.sh");
  }

  /** Whether sudo called for a password since the helper was prepared. */
  asked(): boolean {
    return (
      this.directory !== null && existsSync(path.join(this.directory, "asked"))
    );
  }

  forget(): void {
    if (this.directory)
      rmSync(this.directory, { recursive: true, force: true });
    this.directory = null;
  }
}

export class Runner implements vscode.Disposable {
  private readonly askpass = new AskPass();
  private password: { value: string; at: number } | null = null;
  private readonly ran = new vscode.EventEmitter<{
    args: string[];
    outcome: Outcome;
  }>();
  /** A command ran, as the user asked for it; the reads of `status` are not among them. */
  readonly onDidRun = this.ran.event;

  constructor(
    private readonly binary: () => Rbm | null,
    private readonly log: vscode.LogOutputChannel,
  ) {}

  /** A quiet read: nothing in the log, no notification. */
  async ask(args: string[], cwd: string, timeout = 20_000): Promise<Outcome> {
    const rbm = this.binary();
    if (!rbm)
      return {
        code: null,
        out: "",
        err: "rbm is not installed on this machine",
      };
    return this.execute([rbm.path, "--color", "never", ...args], {
      cwd,
      quiet: true,
      timeout,
    });
  }

  /**
   * Runs rbm in `cwd`. With `root`, rbm may run it again through sudo: when
   * sudo asks for a password, it is asked for here and kept for the next one.
   */
  async run(
    args: string[],
    options: ProcessOptions & { root?: boolean },
  ): Promise<Outcome> {
    const rbm = this.binary();
    if (!rbm)
      return {
        code: null,
        out: "",
        err: "rbm is not installed on this machine",
      };
    const command = [rbm.path, "--color", "never", ...args];
    let outcome: Outcome;
    if (!options.root) {
      // Nothing is asked: where rbm needs root it refuses and says so.
      outcome = await this.execute(command, {
        ...options,
        env: this.env(null, null),
      });
    } else {
      const helper = this.askpass.prepare();
      const password = this.cached();
      outcome = await this.execute(command, {
        ...options,
        env: this.env(helper, password),
      });
      // sudo asked and it did not do: the password was missing, or the one given was wrong.
      const wrong = /incorrect password/.test(outcome.err);
      if (
        outcome.code !== null &&
        outcome.code !== 0 &&
        this.askpass.asked() &&
        (password === null || wrong)
      ) {
        this.password = null;
        const typed = await this.askFor(
          `rbm needs root to change system services in ${options.cwd}`,
        );
        if (typed !== undefined) {
          this.password = { value: typed, at: Date.now() };
          this.askpass.prepare();
          outcome = await this.execute(command, {
            ...options,
            env: this.env(helper, typed),
          });
          if (outcome.code !== 0 && /incorrect password/.test(outcome.err))
            this.password = null;
        }
      }
    }
    this.ran.fire({ args, outcome });
    return outcome;
  }

  /** The password of the last minutes, when there is one. */
  private cached(): string | null {
    const minutes = vscode.workspace
      .getConfiguration("rbm.password")
      .get<number>("cacheMinutes", 5);
    if (this.password && Date.now() - this.password.at < minutes * 60_000)
      return this.password.value;
    this.password = null;
    return null;
  }

  /** Asks for the password and keeps it for what comes next, as the installer does. */
  async passwordFor(reason: string): Promise<string | undefined> {
    const typed = await this.askFor(reason);
    if (typed !== undefined) this.password = { value: typed, at: Date.now() };
    return typed;
  }

  /** Asks for the password in a box that shows nothing of it. */
  private askFor(reason: string): Thenable<string | undefined> {
    const minutes = vscode.workspace
      .getConfiguration("rbm.password")
      .get<number>("cacheMinutes", 5);
    const kept =
      minutes > 0
        ? ` It stays in the memory of this window for ${minutes} minute${minutes === 1 ? "" : "s"} and is never written to a file.`
        : "";
    return vscode.window.showInputBox({
      password: true,
      ignoreFocusOut: true,
      placeHolder: "Password for sudo",
      prompt: `${reason}.${kept}`,
      validateInput: (value) =>
        value === "" ? "The password is empty" : undefined,
    });
  }

  /** The environment of a program: the helper for sudo, and the password when there is one. */
  private env(
    helper: string | null,
    password: string | null,
  ): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    // The extension host may have a shorter PATH than a login shell of the server.
    const places = (env.PATH ?? "").split(":").filter((part) => part !== "");
    for (const place of ["/usr/local/bin", "/usr/bin", "/bin"])
      if (!places.includes(place)) places.push(place);
    env.PATH = places.join(":");
    delete env.SUDO_ASKPASS;
    delete env.RBM_SUDO_PASSWORD;
    if (helper) env.SUDO_ASKPASS = helper;
    if (password !== null) env.RBM_SUDO_PASSWORD = password;
    return env;
  }

  /** Runs a program to its end, line by line: what `run` and the installer share. */
  async execute(command: string[], options: ProcessOptions): Promise<Outcome> {
    const out: string[] = [];
    const err: string[] = [];
    if (!options.quiet)
      this.log.info(`$ ${command.join(" ")}   in ${options.cwd}`);
    const task = async (button: vscode.CancellationToken): Promise<Outcome> => {
      const child = spawn(command[0], command.slice(1), {
        cwd: options.cwd,
        env: options.env ?? process.env,
        stdio: ["pipe", "pipe", "pipe"],
      });
      const ended = new Promise<Outcome>((resolve) => {
        child.once("error", (error: NodeJS.ErrnoException) =>
          resolve({ code: null, out: out.join("\n"), err: error.message }),
        );
        child.once("close", (code, signal) =>
          resolve({
            code,
            out: out.join("\n"),
            err: err.join("\n") || (signal ? `killed by ${signal}` : ""),
          }),
        );
      });
      // Stdin closes at once: no terminal to ask on, so rbm takes the defaults and says so.
      child.stdin?.end(
        options.input === undefined ? undefined : `${options.input}\n`,
      );
      for (const [stream, lines, say] of [
        ["stdout", out, (line: string) => this.log.info(line)],
        ["stderr", err, (line: string) => this.log.warn(line)],
      ] as const) {
        if (!child[stream]) continue;
        createInterface({ input: child[stream] }).on("line", (line) => {
          lines.push(line);
          if (!options.quiet) say(line);
          options.listen?.(line, stream === "stdout" ? "out" : "err");
        });
      }
      // A cancel is Ctrl-C: the program may end by itself; after a while it is made to.
      const stop = (): void => {
        child.kill("SIGINT");
        setTimeout(() => child.kill("SIGKILL"), GRACE).unref();
      };
      // It comes from the outside, from the button of the notification, or from the timeout.
      const outside = options.token?.onCancellationRequested(stop);
      const pressed = button.onCancellationRequested(stop);
      const timer = options.timeout
        ? setTimeout(stop, options.timeout)
        : undefined;
      try {
        return await ended;
      } finally {
        outside?.dispose();
        pressed.dispose();
        if (timer) clearTimeout(timer);
      }
    };
    const outcome = options.title
      ? await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: options.title,
            cancellable: options.cancellable ?? true,
          },
          (_progress, token) => task(token),
        )
      : await task(NEVER);
    if (!options.quiet) {
      if (outcome.code === 0) this.log.debug("exit code 0");
      else this.log.error(`exit code ${outcome.code ?? "none"}`);
    }
    return outcome;
  }

  dispose(): void {
    this.password = null;
    this.askpass.forget();
  }
}
