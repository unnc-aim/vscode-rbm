/**
 * Installing the rbm CLI on this machine: the installer of the repository, run
 * as root, for the whole system. The extension runs the CLI and does not ship
 * it, so this is the one thing it puts there.
 */

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import type { Binary } from "./binary.ts";
import {
  type Outcome,
  type ProcessOptions,
  Runner,
  ok,
  refusal,
} from "./run.ts";

/** The installer, as the README of rbm tells to run it. */
const INSTALLER =
  "https://raw.githubusercontent.com/unnc-aim/rbm/main/scripts/install.sh";
/** What is installed: the binary, the completion, and the startup files, for the whole system. */
const FLAGS = ["--system", "--yes"];

/** The installer of the latest release, or null where it could not be fetched. */
async function download(log: vscode.LogOutputChannel): Promise<string | null> {
  try {
    const response = await fetch(INSTALLER, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } catch (error) {
    log.error(
      `the installer could not be fetched from ${INSTALLER}: ${(error as Error).message}`,
    );
    return null;
  }
}

/** Whether root can be had without a password here. */
async function rootWithoutPassword(runner: Runner): Promise<boolean> {
  const probe = await runner.execute(["sudo", "-n", "true"], {
    cwd: tmpdir(),
    quiet: true,
    timeout: 20_000,
  });
  return ok(probe);
}

/**
 * Installs rbm for the whole system. A password that sudo needs is typed into
 * a box and goes in on stdin: it is written nowhere.
 */
export async function installRbm(
  runner: Runner,
  binary: Binary,
  log: vscode.LogOutputChannel,
): Promise<boolean> {
  const script = await download(log);
  if (script === null) {
    void vscode.window.showErrorMessage(
      "rbm could not be installed: the installer could not be fetched. See the RBM output.",
    );
    return false;
  }
  // The installer is not a secret; it is put down for `bash` to read and taken away after.
  const directory = mkdtempSync(path.join(tmpdir(), "rbm-install-"));
  const file = path.join(directory, "install.sh");
  writeFileSync(file, script, { mode: 0o700 });
  try {
    const root = typeof process.getuid === "function" && process.getuid() === 0;
    let password: string | null = null;
    if (!root && !(await rootWithoutPassword(runner))) {
      password =
        (await runner.passwordFor(
          "sudo needs a password to install rbm for the whole system",
        )) ?? null;
      if (password === null) return false;
    }
    // With `-S` sudo reads the password from stdin; the installer reads nothing after it.
    const command = root
      ? ["bash", file, ...FLAGS]
      : [
          "sudo",
          ...(password === null ? [] : ["-S"]),
          "--",
          "bash",
          file,
          ...FLAGS,
        ];
    log.info(
      `$ ${command.map((word) => (word === file ? "install.sh" : word)).join(" ")}`,
    );
    const running: ProcessOptions = { cwd: tmpdir(), title: "Installing rbm" };
    if (password !== null) running.input = password;
    const outcome: Outcome = await runner.execute(command, running);
    if (ok(outcome)) {
      const found = await binary.refresh();
      if (found)
        void vscode.window.showInformationMessage(
          `rbm ${found.version} is installed on this machine.`,
        );
      else
        void vscode.window.showWarningMessage(
          "The installer ended well, but rbm was not found after it. Open a new window if it does not appear.",
        );
      return true;
    }
    void vscode.window
      .showErrorMessage(
        `rbm could not be installed: ${refusal(outcome)}`,
        "Show Output",
      )
      .then((choice) => {
        if (choice) log.show();
      });
    return false;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
