/**
 * What a session of a service is started with.
 */

import type * as vscode from "vscode";

/** What the session does when it starts; `logs` only follows the journal. */
export type Action = "start" | "restart" | "stop" | "logs";

/** The type of the debug configurations of the extension. */
export const TYPE = "rbm";

/** What a configuration gives as its service to mean every service at once, those that start only when named included. */
export const ALL = "--all";

export interface Launch {
  type: typeof TYPE;
  request: "launch";
  name: string;
  /** The service, as `rbm` takes it on the command line. */
  service: string;
  action: Action;
  /** The directory rbm runs in: the workspace of the service. */
  directory: string;
  /** The journal of the service goes into the Debug Console while the session lives. */
  followLogs: boolean;
  /** The Stop button ends the service with the session. */
  stopOnDisconnect: boolean;
  /** How many lines of the past the journal starts with. */
  lines: number;
}

/** The action a configuration names, `start` where it names none. */
export function actionOf(config: vscode.DebugConfiguration): Action {
  const { action } = config;
  return action === "stop" || action === "restart" || action === "logs"
    ? action
    : "start";
}

/** A launch from what was given, with what was left out filled in. */
export function launchOf(
  config: vscode.DebugConfiguration,
  directory: string,
  lines: number,
): Launch {
  const action = actionOf(config);
  return {
    type: TYPE,
    request: "launch",
    name:
      typeof config.name === "string" && config.name !== ""
        ? config.name
        : `${action} ${config.service}`,
    // As rbm takes a unit: with or without the suffix; the session of a service is one, however it is named.
    service: String(config.service).replace(/\.service$/, ""),
    action,
    directory,
    followLogs: config.followLogs !== false,
    stopOnDisconnect: config.stopOnDisconnect !== false,
    lines: typeof config.lines === "number" ? config.lines : lines,
  };
}
