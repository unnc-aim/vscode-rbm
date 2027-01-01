/**
 * What a terminal is given: the line it runs and the name it goes by.
 */

import type { Rbm } from "./binary.ts";

/** What a service is to a terminal: its actions, or its journal. */
export type Use = "act" | "logs";

/** A word for a shell: as it is where the shell reads nothing into it, in single quotes otherwise. */
export function shellWord(word: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", `'\\''`)}'`;
}

/** The line a terminal runs for rbm: by its bare name where the PATH has it, by where it was found otherwise. */
export function lineOf(rbm: Rbm, args: string[]): string {
  const slash = rbm.path.lastIndexOf("/");
  const onPath = (process.env.PATH ?? "")
    .split(":")
    .some((part) => part === rbm.path.slice(0, slash));
  const program = onPath ? rbm.path.slice(slash + 1) : rbm.path;
  return [program, ...args].map(shellWord).join(" ");
}

/** What the terminal of a service is named by. */
export function nameOf(use: Use, service: string): string {
  return use === "logs" ? `RBM: logs ${service}` : `RBM: ${service}`;
}
