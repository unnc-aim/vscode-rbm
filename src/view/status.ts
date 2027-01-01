/**
 * What the services of the family are doing, read from `rbm status --json`
 * where the workspaces are, and read again while anyone is looking.
 */

import * as vscode from "vscode";
import { type ServiceStatus, type Summary, readStatus } from "../rbm/json.ts";
import { Runner, ok } from "../cli/run.ts";

/** A service, by the file that declares it and its name. */
export function key(file: string | null, name: string): string {
  return `${file ?? ""}|${name}`;
}

/** What a service, a workspace or the family counts. */
export interface Count extends Summary {
  /** Services running whose check fails. */
  unhealthy: number;
}

export interface Snapshot {
  /** The services by their file and name. */
  services: Map<string, ServiceStatus>;
  /** The services by name alone, where only one of the family has it. */
  named: Map<string, ServiceStatus>;
  /** The counts of each workspace that declares services. */
  workspaces: Map<string, Count>;
  /** Why nothing could be read, when nothing could. */
  problem: string | null;
  /** When it was read; 0 while nothing was. */
  at: number;
}

export const NOTHING: Snapshot = {
  services: new Map(),
  named: new Map(),
  workspaces: new Map(),
  problem: null,
  at: 0,
};

/** Nothing counted yet. */
const NOTHING_COUNTED: Count = {
  services: 0,
  active: 0,
  inactive: 0,
  failed: 0,
  restarting: 0,
  changing: 0,
  unhealthy: 0,
};

/** The directory a file is in. */
function directory(file: string): string {
  const cut = file.endsWith("/") ? file.slice(0, -1) : file;
  const at = cut.lastIndexOf("/");
  return at <= 0 ? "/" : cut.slice(0, at);
}

/** The first line rbm wrote when it refused, without its `error:` and its caret. */
function problemOf(outcome: { err: string }): string {
  const line = outcome.err.split("\n").find((one) => one.trim() !== "");
  return line
    ? line.replace(/^(error|warning): /, "")
    : "rbm status did not answer";
}

export class Status implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Snapshot>();
  readonly onDidChange = this.changed.event;
  private timer: NodeJS.Timeout | null = null;
  private reading = false;
  private pending = false;
  private current: Snapshot = NOTHING;

  constructor(
    private readonly runner: Runner,
    /** The directories to read from: those of the workspaces the folders of the window are in. */
    private readonly polls: () => string[],
  ) {}

  get snapshot(): Snapshot {
    return this.current;
  }

  /** Reads again every `seconds`, or only when asked with 0. */
  pace(seconds: number): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (seconds > 0)
      this.timer = setInterval(() => void this.refresh(), seconds * 1000);
  }

  /** Reads what the services are doing; a read already on the way takes this one along. */
  async refresh(): Promise<void> {
    if (this.reading) {
      this.pending = true;
      return;
    }
    this.reading = true;
    try {
      do {
        this.pending = false;
        this.current = await this.read();
        this.changed.fire(this.current);
      } while (this.pending);
    } finally {
      this.reading = false;
    }
  }

  private async read(): Promise<Snapshot> {
    const services = new Map<string, ServiceStatus>();
    const workspaces = new Map<string, Count>();
    let problem: string | null = null;
    const reads = this.polls().map(async (cwd) => {
      const outcome = await this.runner.ask(["status", "--json"], cwd);
      if (!ok(outcome)) {
        problem ??= problemOf(outcome);
        return;
      }
      try {
        for (const service of readStatus(outcome.out).services)
          services.set(key(service.from, service.name), service);
      } catch (error) {
        problem ??= (error as Error).message;
      }
    });
    await Promise.all(reads);
    // What each workspace counts, and the services that only one workspace names.
    const named = new Map<string, ServiceStatus>();
    const duplicates = new Set<string>();
    for (const service of services.values()) {
      const file = directory(service.from);
      // Counted as rbm counts: a service the manager starts again among the failed, and on its own.
      const count = workspaces.get(file) ?? { ...NOTHING_COUNTED };
      count.services += 1;
      if (service.state === "active") count.active += 1;
      else if (service.state === "failed") count.failed += 1;
      else if (service.state === "restarting") {
        count.failed += 1;
        count.restarting += 1;
      } else if (service.state === "changing") count.changing += 1;
      else count.inactive += 1;
      if (service.health?.status === "unhealthy") count.unhealthy += 1;
      workspaces.set(file, count);
      if (named.has(service.name)) duplicates.add(service.name);
      else named.set(service.name, service);
    }
    for (const name of duplicates) named.delete(name);
    return { services, named, workspaces, problem, at: Date.now() };
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
