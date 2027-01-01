/**
 * What the commands share: where a command was started from, which workspace
 * or service it acts on, and how its ending is told.
 */

import * as vscode from "vscode";
import type { Rbm } from "../cli/binary.ts";
import { type Outcome, refusal, ok } from "../cli/run.ts";
import type { RbmFile } from "../rbm/file.ts";
import type { Edit } from "../rbm/format.ts";
import { contains, parent, resolve, type Node, FILE } from "../rbm/family.ts";
import { stateWord } from "../rbm/state.ts";
import { isConfig, rangeOf } from "../providers/model.ts";
import type { ServiceItem, WorkspaceItem } from "../view/tree.ts";
import type { Tree } from "../view/tree.ts";

/** What a command was started with: a document or a directory first, as the buttons and the view pass them. */
export interface Where {
  /** The directory rbm runs in. */
  directory?: string;
  /** The rbm.toml a button was pressed in. */
  config?: string;
  line?: number;
}

/**
 * A row of the RBM Services view, as a command of the view's menus is started
 * with it: the extension host hands the extension its own item.
 */
export function row(args: unknown[]): WorkspaceItem | ServiceItem | undefined {
  const first: unknown = args[0];
  if (first === null || typeof first !== "object") return undefined;
  const item = first as Record<string, unknown>;
  // What a workspace or service row is told by; a notice acts by its own command.
  if (
    (item.kind !== "workspace" && item.kind !== "service") ||
    typeof item.node !== "object" ||
    item.node === null
  )
    return undefined;
  return first as WorkspaceItem | ServiceItem;
}

/** Reads the first argument: a row of the view, the URI of a document, the path of its file, or a directory. */
export function where(args: unknown[]): Where {
  // The workspace the row stands in, and for a service its line.
  const item = row(args);
  if (item)
    return item.kind === "service"
      ? { directory: item.node.directory, line: item.service.line }
      : { directory: item.node.directory };
  const first = args[0];
  if (typeof first !== "string" || first === "") return {};
  const path = first.includes("://") ? vscode.Uri.parse(first).path : first;
  const line = typeof args[1] === "number" ? { line: args[1] } : {};
  if (path.endsWith(`/${FILE}`))
    return {
      config: path,
      directory: resolve(parent(path) ?? "/", ""),
      ...line,
    };
  return { directory: resolve(path, ""), ...line };
}

/** The name a command was started with, after its place: a service's row names it. */
export function named(args: unknown[], at: number): string | undefined {
  const item = row(args);
  if (at === 1 && item?.kind === "service") return item.service.name;
  return typeof args[at] === "string" && args[at] !== "" ? args[at] : undefined;
}

/** The name of a directory, as a command says it. */
export function called(directory: string): string {
  return (
    directory
      .split("/")
      .filter((part) => part !== "")
      .at(-1) ?? "/"
  );
}

/** Whether rbm may run: the workspace is trusted, and rbm is on this machine. */
export function ready(binary: () => Rbm | null): Rbm | null {
  if (!vscode.workspace.isTrusted) {
    void vscode.window.showWarningMessage(
      "rbm does not run in a workspace that is not trusted: it would change system services.",
    );
    return null;
  }
  const rbm = binary();
  if (rbm) return rbm;
  void vscode.window
    .showWarningMessage("rbm is not installed on this machine.", "Install rbm")
    .then((choice) => {
      if (choice) void vscode.commands.executeCommand("rbm.install");
    });
  return null;
}

/** How a command ended: quietly when well, with what rbm said when not. */
export async function report(
  outcome: Outcome,
  verb: string,
  log: vscode.LogOutputChannel,
  done?: string,
): Promise<void> {
  if (ok(outcome)) {
    if (done) void vscode.window.showInformationMessage(done);
    return;
  }
  const first = refusal(outcome).split("\n")[0];
  const choice = await vscode.window.showErrorMessage(
    `rbm ${verb} did not do: ${first}`,
    "Show Output",
  );
  if (choice) log.show();
}

/** Saves the rbm.toml files under `directory` that are open and changed, before rbm reads them. */
export async function saved(directory: string): Promise<void> {
  if (!vscode.workspace.getConfiguration("rbm").get("saveBeforeRun", true))
    return;
  for (const document of vscode.workspace.textDocuments) {
    if (
      isConfig(document) &&
      document.isDirty &&
      document.uri.scheme === "file" &&
      contains(directory, document.uri.path)
    ) {
      await document.save();
    }
  }
}

/** Writes changes into a document as one edit, made from the end of the file, and shows the line of the first. False where nothing was written. */
export async function write(
  document: vscode.TextDocument,
  file: RbmFile,
  edits: Edit[],
): Promise<boolean> {
  if (edits.length === 0) return false;
  // Changes in one file are made from the end, so that what stands before them stays where it is.
  edits.sort((a, b) => b.span.start - a.span.start);
  const edit = new vscode.WorkspaceEdit();
  for (const { span, text } of edits)
    edit.replace(document.uri, rangeOf(document, file, span), text);
  if (!(await vscode.workspace.applyEdit(edit))) return false;
  // The first change in the file; a line added stands after the one its offset is at.
  const first = edits[edits.length - 1];
  const line =
    document.positionAt(first.span.start).line +
    (first.text.startsWith("\n") ? 1 : 0);
  await vscode.window.showTextDocument(document, {
    selection: new vscode.Range(line, 0, line, 0),
  });
  return true;
}

/** The services of the family, with what they are doing, to pick one from. */
export async function pickService(
  tree: Tree,
): Promise<ServiceItem | undefined> {
  const items = tree.services();
  if (items.length === 0) {
    void vscode.window
      .showInformationMessage(
        "This workspace declares no service yet. Add one with the RBM Services view.",
        "Add a Service",
      )
      .then((choice) => {
        if (choice) void vscode.commands.executeCommand("rbm.add");
      });
    return undefined;
  }
  if (items.length === 1) return items[0];
  const picked = await vscode.window.showQuickPick(
    items.map((item) => ({
      label: item.service.name,
      description: [
        stateWord(item.state),
        item.node.directory
          .split("/")
          .filter((part) => part !== "")
          .at(-1) ?? item.node.directory,
      ].join(" · "),
      item,
    })),
    { title: "RBM: service", placeHolder: "Which service?" },
  );
  return picked?.item;
}

/** The workspaces of the family that read, to pick one from. */
export async function pickWorkspace(tree: Tree): Promise<Node | undefined> {
  const nodes = tree.walk();
  if (nodes.length === 0) {
    const choice = await vscode.window.showInformationMessage(
      "No rbm.toml was found in this workspace or in any directory above it.",
      "Create one with rbm init",
    );
    if (choice) void vscode.commands.executeCommand("rbm.init");
    return undefined;
  }
  if (nodes.length === 1) return nodes[0];
  const picked = await vscode.window.showQuickPick(
    nodes.map((node) => ({
      label:
        node.directory
          .split("/")
          .filter((part) => part !== "")
          .at(-1) ?? node.directory,
      description: node.entry ?? node.directory,
      node,
    })),
    { title: "RBM: workspace", placeHolder: "Which workspace?" },
  );
  return picked?.node;
}

/** The rbm.toml a command edits: the one it was started from, the one in the editor, or the one picked. */
export async function opened(
  args: unknown[],
  tree: Tree,
): Promise<vscode.TextDocument | undefined> {
  const config = where(args).config;
  const active = vscode.window.activeTextEditor?.document;
  const known =
    config ??
    (active && isConfig(active) && active.uri.scheme === "file"
      ? active.uri.path
      : undefined);
  if (known) {
    try {
      return await vscode.workspace.openTextDocument(vscode.Uri.file(known));
    } catch {
      void vscode.window.showErrorMessage(
        `rbm.toml could not be read: ${known}`,
      );
      return undefined;
    }
  }
  const node = await pickWorkspace(tree);
  return node
    ? vscode.workspace.openTextDocument(
        vscode.Uri.file(node.file ?? `${node.directory}/${FILE}`),
      )
    : undefined;
}

/** The directory of the rbm.toml in the active editor, when it is on disk. */
function edited(): string | undefined {
  const document = vscode.window.activeTextEditor?.document;
  return document && isConfig(document) && document.uri.scheme === "file"
    ? resolve(parent(document.uri.path) ?? "/", "")
    : undefined;
}

/** Which workspace, and which service, a command acts on. */
export class Targets {
  constructor(private readonly tree: Tree) {}

  /** The workspace: where the command was started, the file in the editor, or the one picked. */
  async workspace(args: unknown[]): Promise<string | undefined> {
    const told = where(args).directory;
    if (told) return told;
    const inEditor = edited();
    if (inEditor) return inEditor;
    return (await pickWorkspace(this.tree))?.directory;
  }

  /** The service: the one named where the command was started, or the one picked. */
  async service(args: unknown[]): Promise<ServiceItem | undefined> {
    const place = where(args);
    const name = named(args, 1);
    const items = this.tree.services();
    if (name) {
      // A name that more than one workspace uses is told apart by the directory.
      const found = items.filter(
        (item) => item.service.name === name.replace(/\.service$/, ""),
      );
      const byPlace = place.directory
        ? found.find((item) => item.node.directory === place.directory)
        : undefined;
      if (byPlace ?? found[0]) return byPlace ?? found[0];
      // Not in the family as the view read it: it is run for all that, where it was named.
      return {
        kind: "service",
        node: standing(place.directory),
        service: {
          name,
          unit: `${name}.service`,
          description: null,
          command: null,
          requires: [],
          line: 0,
        },
        state: null,
      };
    }
    return pickService(this.tree);
  }
}

/** A directory to run in, for a service the view does not know. */
function standing(directory?: string): Node {
  const where = resolve(directory ?? "/", "");
  return {
    directory: where,
    file: `${where}/${FILE}`,
    state: "workspace",
    error: null,
    services: [],
    children: [],
    entry: null,
    depth: 0,
  };
}
