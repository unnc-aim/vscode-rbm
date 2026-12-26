/**
 * The sessions that live, one a service: a new one ends the old, which leaves
 * the service to it. VS Code of this version tells of one session at a time,
 * so the ones of the extension are followed here as they start and end.
 */

import * as vscode from "vscode";
import { type Launch, TYPE } from "./launch.ts";

/** The sessions of the extension that live, by the service each was started for. */
const living = new Map<string, Set<vscode.DebugSession>>();

/** For each service, how many of its sessions are ending for a new one: an old session leaves the service running. */
const leaving = new Map<string, number>();

/** Whether the session of a service that is ending was replaced, the new one taking the service over. */
export function takenOver(service: string): boolean {
  return (leaving.get(service) ?? 0) > 0;
}

/** Whether a session is one of the extension, and for which service; null for any other. */
function serviceOf(session: vscode.DebugSession): string | null {
  const service = session.configuration?.service;
  return session.type === TYPE && typeof service === "string" ? service : null;
}

/** Follows the sessions as they start and end, for as long as the extension lives. */
export function followSessions(): vscode.Disposable[] {
  return [
    vscode.debug.onDidStartDebugSession((session) => {
      const service = serviceOf(session);
      if (service === null) return;
      const known = living.get(service) ?? new Set<vscode.DebugSession>();
      known.add(session);
      living.set(service, known);
    }),
    vscode.debug.onDidTerminateDebugSession((session) => {
      const service = serviceOf(session);
      if (service !== null) living.get(service)?.delete(session);
    }),
  ];
}

/** How long a session that will not end is waited for. */
const PATIENCE = 5000;

/**
 * Ends a session of the service, and says when it has ended, or when waiting
 * for it is given up: it leaves the service running either way, as the new
 * session takes it over.
 */
async function release(
  service: string,
  session: vscode.DebugSession,
): Promise<void> {
  leaving.set(service, (leaving.get(service) ?? 0) + 1);
  try {
    await new Promise<void>((resolve) => {
      const listening = vscode.debug.onDidTerminateDebugSession((one) => {
        if (one.id !== session.id) return;
        listening.dispose();
        resolve();
      });
      setTimeout(() => {
        listening.dispose();
        resolve();
      }, PATIENCE).unref?.();
      void Promise.resolve(vscode.debug.stopDebugging(session)).catch(
        () => undefined,
      );
    });
  } finally {
    // The hand-over is over: a session that ends from here on stops its service again.
    const left = (leaving.get(service) ?? 1) - 1;
    if (left > 0) leaving.set(service, left);
    else leaving.delete(service);
  }
}

/** Starts a session. One of the same service that lives ends first, without stopping the service. */
export async function startSession(launch: Launch): Promise<boolean> {
  const old = [...(living.get(launch.service) ?? [])];
  await Promise.all(old.map((session) => release(launch.service, session)));
  return vscode.debug.startDebugging(undefined, { ...launch });
}
