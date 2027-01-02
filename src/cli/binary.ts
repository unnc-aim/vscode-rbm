/**
 * The rbm executable on this machine, wherever it is: the extension runs the
 * CLI and does not ship it.
 */

import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import * as vscode from "vscode";

export interface Rbm {
  path: string;
  /** The version as `rbm --version` says it after its name: `0.1.2`. */
  version: string;
  /** Whether `status` takes `--json`, as this extension reads it. */
  json: boolean;
}

/** Where a bare name is looked for after the PATH of the extension host. */
const PLACES = [
  "/usr/local/bin",
  "/usr/local/sbin",
  "~/.local/bin",
  "/usr/bin",
  "/bin",
];
/** How long a program may take to answer. */
const PATIENCE = 5000;

/** Runs a program and takes its output, or null where it does not answer. */
function says(program: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      program,
      args,
      { timeout: PATIENCE, env: { PATH: process.env.PATH ?? "" } },
      (error, stdout) =>
        resolve(error && stdout === "" ? null : String(stdout)),
    );
  });
}

async function executable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** A path as the user writes it: `~` for the home directory. */
function expanded(path: string): string {
  return path.replace(/^~(?=$|\/)/, homedir());
}

/** The rbm the setting names, looked for where it can be. */
async function find(setting: string): Promise<Rbm | null> {
  const name = setting.trim() || "rbm";
  const directories = (process.env.PATH ?? "")
    .split(":")
    .filter((part) => part !== "");
  const candidates = name.includes("/")
    ? [expanded(name)]
    : [...directories, ...PLACES].map((place) => `${expanded(place)}/${name}`);
  for (const candidate of candidates) {
    if (!(await executable(candidate))) continue;
    const said = (await says(candidate, ["--version"]))?.trim().split("\n")[0];
    const version = said?.match(/^rbm (.+)$/)?.[1];
    // Something of the name that does not answer as rbm is not it.
    if (!version) continue;
    const json = ((await says(candidate, ["status", "--help"])) ?? "").includes(
      "--json",
    );
    return { path: candidate, version, json };
  }
  return null;
}

export class Binary {
  private found: Rbm | null | undefined;
  private readonly changed = new vscode.EventEmitter<Rbm | null>();
  readonly onDidChange = this.changed.event;
  private queue: Promise<unknown> = Promise.resolve();

  /** What was found the last time; null before the first look found nothing. */
  get current(): Rbm | null {
    return this.found ?? null;
  }

  /** Looks again, by the setting as it is now. */
  async refresh(): Promise<Rbm | null> {
    const look = this.queue.then(async () => {
      const setting = vscode.workspace
        .getConfiguration("rbm")
        .get<string>("binaryPath", "rbm");
      const found = await find(setting);
      const same =
        found?.path === this.found?.path &&
        found?.version === this.found?.version &&
        found?.json === this.found?.json;
      this.found = found;
      if (!same) this.changed.fire(found);
      return found;
    });
    // Looks run one after the other, and one that fails is not the end of them.
    this.queue = look.catch(() => undefined);
    return look;
  }
}
