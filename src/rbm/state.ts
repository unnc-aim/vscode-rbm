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
    case "restarting":
      return "restarting";
  }
}

/** What the health of a service is called in the view; null where nothing is said of it. */
export function healthWord(state: ServiceStatus | null): string | null {
  switch (state?.health?.status) {
    case "healthy":
      return "healthy";
    case "starting":
      return "starting";
    case "unhealthy":
      return "unhealthy";
    default:
      return null;
  }
}

/** How long a service is active, as `rbm status` writes it: `12s`, `5m`, `3h04m`, `2d`; null where it is not. */
export function upFor(seconds: number | null): string | null {
  if (seconds === null) return null;
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400)
    return `${Math.floor(seconds / 3_600)}h${String(Math.floor((seconds % 3_600) / 60)).padStart(2, "0")}m`;
  return `${Math.floor(seconds / 86_400)}d`;
}

/** How a service ended, as `rbm status` writes it: `exit status 3`, `signal 9`; null where it did not. */
export function exitWord(state: ServiceStatus | null): string | null {
  if (!state?.exit) return null;
  return "status" in state.exit
    ? `exit status ${state.exit.status}`
    : `signal ${state.exit.signal}`;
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
    // Started again by the manager: stopped or started from the beginning, not started again.
    case "restarting":
      return ["stop", "restart", "logs"];
    case "missing":
      return [];
  }
}
