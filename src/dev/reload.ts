/**
 * The loop of developing the extension. `scripts/dev.sh` installs a fresh build
 * over this one and writes a marker file, which the running extension watches:
 * the window takes the new build with no reload by hand.
 *
 * The marker holds the sha256 of the `package.json` that was installed. It is
 * this one's when code alone changed, and the extension host restarts; commands
 * and menus reach a window only through a reload of the whole window, which is
 * what another hash gets.
 */

import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

import type * as vscode from "vscode";

/** How often the marker is looked at, in milliseconds. */
export const PERIOD = 2000;

/** The name of the extension's data directory: `dev-reload` is written below it. */
export const DATA = "vscode-rbm";

/**
 * Where the marker is: under the configuration directory of the user, which is
 * where `scripts/dev.sh` writes it. `$XDG_CONFIG_HOME` names it where it is
 * set to an absolute path, as everywhere else on this machine.
 */
export function markerPath(
  configHome: string | undefined,
  home: string,
): string {
  const base =
    configHome && isAbsolute(configHome) ? configHome : join(home, ".config");
  return join(base, DATA, "dev-reload");
}

/** When the marker was last written; undefined while there is none. */
function mtime(marker: string): number | undefined {
  try {
    return statSync(marker).mtimeMs;
  } catch {
    return undefined;
  }
}

/** What the marker says; undefined while it is empty or cannot be read. */
function text(marker: string): string | undefined {
  try {
    const content = readFileSync(marker, "utf8").trim();
    return content === "" ? undefined : content;
  } catch {
    return undefined;
  }
}

/** The sha256 of a file as the marker holds it; undefined when it cannot be read. */
function hashOf(file: string): string | undefined {
  try {
    return createHash("sha256").update(readFileSync(file)).digest("hex");
  } catch {
    return undefined;
  }
}

/**
 * Whether the marker was written since it was last looked at. One that appears
 * counts; one that goes does not.
 */
export function written(
  last: number | undefined,
  now: number | undefined,
): boolean {
  return now !== undefined && now !== last;
}

/**
 * What a written marker asks for: the extension host alone when the build it
 * names has the manifest of this one, the whole window otherwise.
 */
export function asks(
  marker: string | undefined,
  own: string | undefined,
): "restart" | "reload" {
  return marker !== undefined && marker === own ? "restart" : "reload";
}

/** Watches the marker, and says when it was written. */
export class Reload implements vscode.Disposable {
  private last: number | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    /** The directory of the extension that runs: its `package.json` is what the marker is compared with. */
    extensionPath: string,
    onChange: (what: "restart" | "reload") => void,
    marker: string = markerPath(process.env.XDG_CONFIG_HOME, homedir()),
    period: number = PERIOD,
  ) {
    // The marker as it is now is the baseline: one left by an earlier build reloads nothing at startup.
    this.last = mtime(marker);
    const own = hashOf(join(extensionPath, "package.json"));
    this.timer = setInterval(() => {
      const now = mtime(marker);
      if (!written(this.last, now)) return;
      const content = text(marker);
      // Written in two steps: found empty, it is looked at again next time.
      if (content === undefined) return;
      this.last = now;
      onChange(asks(content, own));
    }, period);
  }

  dispose(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
