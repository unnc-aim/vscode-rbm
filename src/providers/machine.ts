/**
 * What the machine says of a workspace, which its rbm.toml alone does not: the
 * scripts there are to source, and the workspaces below it. Read through VS
 * Code, so it is the server's machine over Remote-SSH.
 */

import * as vscode from "vscode";

/** Directories that hold no workspace of their own. */
const SKIPPED = new Set([
  "build",
  "install",
  "log",
  ".git",
  "node_modules",
  ".vscode",
]);
/** How far down a workspace is looked for. */
const DEPTH = 3;
const FRESH = 10_000;

export class Machine {
  private readonly cache = new Map<string, { at: number; value: string[] }>();

  /** The scripts a shell could source for the workspace of `config`: those of ROS, then those it built, by colcon or by catkin. */
  async scripts(config: vscode.Uri): Promise<string[]> {
    const directory = config.with({ path: directoryPath(config.path) });
    const ros = await this.ros();
    const own: string[] = [];
    for (const name of [
      "install/setup",
      "install/local_setup",
      "log/latest_setup",
      "devel/setup",
    ]) {
      for (const shell of ["bash", "zsh", "sh", "fish"]) {
        if (
          await this.isAFile(
            directory.with({ path: `${directory.path}/${name}.${shell}` }),
          )
        )
          own.push(`${name}.${shell}`);
      }
    }
    return [...ros, ...own];
  }

  /** The workspaces below the workspace in `directory`, by their path from it. */
  async workspaces(directory: string): Promise<string[]> {
    const known = this.cache.get(directory);
    if (known && Date.now() - known.at < FRESH) return known.value;
    const found: string[] = [];
    await this.walk(vscode.Uri.file(directory), "", 0, found);
    this.cache.set(directory, { at: Date.now(), value: found });
    return found;
  }

  /** Forgets what was found below `directory`: a file there changed. */
  invalidate(directory: string): void {
    this.cache.delete(directory);
  }

  private async walk(
    directory: vscode.Uri,
    path: string,
    depth: number,
    found: string[],
  ): Promise<void> {
    if (depth >= DEPTH) return;
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(directory);
    } catch {
      return;
    }
    for (const [name, type] of entries) {
      // A symbolic link is not followed: it could lead around in a circle.
      if (
        (type & vscode.FileType.SymbolicLink) !== 0 ||
        (type & vscode.FileType.Directory) === 0
      )
        continue;
      if (name.startsWith(".") || SKIPPED.has(name)) continue;
      const below = path ? `${path}/${name}` : name;
      if (
        await this.isAFile(
          directory.with({ path: `${directory.path}/${name}/rbm.toml` }),
        )
      )
        found.push(below);
      await this.walk(
        directory.with({ path: `${directory.path}/${name}` }),
        below,
        depth + 1,
        found,
      );
    }
  }

  /** The setup scripts of the ROS distributions on this machine. */
  private async ros(): Promise<string[]> {
    const known = this.cache.get("/opt/ros");
    if (known && Date.now() - known.at < FRESH) return known.value;
    const found: string[] = [];
    try {
      for (const [name, type] of await vscode.workspace.fs.readDirectory(
        vscode.Uri.file("/opt/ros"),
      )) {
        if ((type & vscode.FileType.Directory) === 0 || name.startsWith("."))
          continue;
        for (const shell of ["bash", "zsh", "sh", "fish"]) {
          if (
            await this.isAFile(
              vscode.Uri.file(`/opt/ros/${name}/setup.${shell}`),
            )
          )
            found.push(`/opt/ros/${name}/setup.${shell}`);
        }
      }
    } catch {
      // No ROS here.
    }
    this.cache.set("/opt/ros", { at: Date.now(), value: found });
    return found;
  }

  private async isAFile(uri: vscode.Uri): Promise<boolean> {
    try {
      return (
        (await vscode.workspace.fs.stat(uri)).type === vscode.FileType.File
      );
    } catch {
      return false;
    }
  }
}

/** The directory a path is in. */
export function directoryPath(path: string): string {
  const cut = path.endsWith("/") ? path.slice(0, -1) : path;
  const at = cut.lastIndexOf("/");
  return at <= 0 ? "/" : cut.slice(0, at);
}
