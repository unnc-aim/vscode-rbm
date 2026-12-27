/**
 * What a service is doing, as `rbm status --json` says, and what may be done
 * to it as it is: a service that is stopped is not stopped again, and one that
 * is not running is not restarted.
 */

import type { ServiceStatus } from "./json.ts";

/** What a state is called in the view. */
export function stateWord(state: ServiceStatus | null): string {
  if (!state) return "unknown";
  switch (state.state) {
    case "active":
      return "running";
    case "inactive":
      return "stopped";
    case "failed":
      return "failed";
    case "changing":
      return "changing";
    case "missing":
      return "missing";
  }
}

/** What a button above a service does. */
export type Action = "start" | "stop" | "restart" | "logs";

/**
 * What may be done to a service in the state it is in. Nothing was read of
 * its state: everything, as nothing says a command cannot be done. A unit
 * that is not installed has nothing to start, stop or read: `rbm apply` is
 * what it takes.
 */
export function actionsOf(state: ServiceStatus | null): Action[] {
  if (!state) return ["start", "stop", "restart", "logs"];
  switch (state.state) {
    case "active":
      return ["stop", "restart", "logs"];
    case "inactive":
      return ["start", "logs"];
    // Failed is not stopped: `stop` clears it, and `start` runs it again.
    case "failed":
      return ["start", "stop", "logs"];
    // On its way up or down: left to get there.
    case "changing":
      return ["logs"];
    case "missing":
      return [];
  }
}
