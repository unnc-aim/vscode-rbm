/**
 * What every command has: rbm, its log, the view, and the settings.
 */

import type * as vscode from "vscode";
import type { Rbm } from "../cli/binary.ts";
import type { Runner } from "../cli/run.ts";
import type { Terminals } from "../cli/terminal.ts";
import type { Tree } from "../view/tree.ts";

export interface Tools {
  runner: Runner;
  /** The integrated terminal, where a service is started, stopped, restarted and its journal followed. */
  terminals: Terminals;
  log: vscode.LogOutputChannel;
  /** The rbm of this machine, as last found. */
  binary(): Rbm | null;
  /** The view: the family as it was last read from the files. */
  tree: Tree;
  /** How many lines of the past a journal starts with. */
  lines(): number;
}
