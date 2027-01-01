/**
 * The RBM Services view, in the Run and Debug panel: the family of the
 * workspaces of the window, nested as they register each other, with every
 * service and what it is doing.
 */

import * as vscode from "vscode";
import type { Rbm } from "../cli/binary.ts";
import {
  type Node,
  type ServiceInfo,
  FILE,
  above,
  below,
  forest,
  parent,
  resolve,
  workspace,
} from "../rbm/family.ts";
import type { ServiceStatus } from "../rbm/json.ts";
import { exitWord, healthWord, stateWord, upFor } from "../rbm/state.ts";
import type { Machine } from "../providers/machine.ts";
import { directoryOf, isConfig } from "../providers/model.ts";
import { files } from "./files.ts";
import { type Snapshot, key } from "./status.ts";

export interface Notice {
  kind: "notice";
  id: string;
  label: string;
  detail: string;
  icon: string;
  tooltip: string;
  command: string;
}

export interface WorkspaceItem {
  kind: "workspace";
  node: Node;
  /** Whether a folder of the window is in it. */
  own: boolean;
}

export interface ServiceItem {
  kind: "service";
  node: Node;
  service: ServiceInfo;
  /** What systemd says of it; null while nothing does. */
  state: ServiceStatus | null;
}

export type Item = Notice | WorkspaceItem | ServiceItem;

/** A row that says what stands, and does something about it when picked. */
function notice(
  id: string,
  label: string,
  detail: string,
  icon: string,
  tooltip: string,
  command: string,
): Notice {
  return { kind: "notice", id, label, detail, icon, tooltip, command };
}

/** How the changes of a moment are given to settle. */
const DELAY = 300;

/** The directory a file is in. */
function directory(file: string): string {
  return parent(file) ?? "/";
}

/** What is said of a service next to its name. */
function said(state: ServiceStatus | null): string {
  if (!state) return "";
  const words: string[] = [];
  switch (state.state) {
    case "active": {
      words.push(
        state.subState === "running" || state.subState === null
          ? "running"
          : `active, ${state.subState}`,
      );
      // What its check says, where the service has one.
      const health = healthWord(state);
      if (health) words.push(health);
      break;
    }
    case "inactive":
      words.push("stopped");
      break;
    case "failed":
      words.push("failed");
      break;
    case "changing":
      words.push("changing");
      break;
    case "restarting":
      words.push("restarting");
      break;
    case "missing":
      words.push(state.hint ?? "not installed");
      break;
  }
  const kept: string[] = [];
  if (state.start === "manual") kept.push("manual");
  if (state.stop === "manual") kept.push("kept running");
  if (kept.length > 0) words.push(kept.join(", "));
  if (state.enable === false && state.state !== "missing")
    words.push("not on boot");
  return words.join(" · ");
}

export class Tree implements vscode.TreeDataProvider<Item>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Item | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly view: vscode.TreeView<Item>;
  private readonly listening: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;
  /** The roots of the family, as last read from the files. */
  private roots: Node[] = [];
  /** The workspaces the folders of the window are in. */
  private own = new Set<string>();
  private problem: string | null = null;
  private building: Promise<void> | null = null;

  constructor(
    private readonly status: () => Snapshot,
    private readonly machine: Machine,
    private readonly binary: () => Rbm | null,
  ) {
    this.view = vscode.window.createTreeView("rbm.services", {
      treeDataProvider: this,
      showCollapseAll: true,
    });
    const watcher = vscode.workspace.createFileSystemWatcher(`**/${FILE}`);
    const settle = () => this.soon();
    this.listening.push(
      watcher,
      watcher.onDidCreate(settle),
      watcher.onDidChange(settle),
      watcher.onDidDelete(settle),
      vscode.workspace.onDidChangeWorkspaceFolders(settle),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (isConfig(document)) this.soon();
      }),
    );
  }

  /** Reads the files again, once the changes of a moment have settled. */
  private soon(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.build(), DELAY);
  }

  /** The family of the window, from the files. Reads already on the way end first. */
  async build(): Promise<void> {
    if (this.building) await this.building;
    const reading = this.read();
    this.building = reading;
    try {
      await reading;
    } finally {
      if (this.building === reading) this.building = null;
    }
  }

  private async read(): Promise<void> {
    const trees: Node[] = [];
    const own = new Set<string>();
    const built = new Set<string>();
    let problem: string | null = null;
    try {
      for (const folder of this.folders()) {
        // The rbm.toml above the folder, the nearest first; or the workspaces directly in it.
        const higher = await above(folder, files);
        const configs = higher.length > 0 ? higher : await below(folder, files);
        if (configs.length === 0) continue;
        if (higher.length > 0) own.add(directory(configs[0]));
        else for (const config of configs) own.add(directory(config));
        for (const config of [...configs].reverse()) {
          if (built.has(config)) continue;
          built.add(config);
          trees.push(await workspace(config, files));
        }
      }
    } catch (error) {
      problem = (error as Error).message;
    }
    this.roots = forest(trees);
    this.own = own;
    this.problem = problem;
    await this.keys();
    this.changed.fire(undefined);
    // What stands below without being registered is looked for on the disk, which takes its time over a remote: after the first rows are there.
    await this.strays(trees);
  }

  /** The workspaces below the roots that no file registers, as the disk has them: read too, under the nearest one that holds them. */
  private async strays(trees: Node[]): Promise<void> {
    const before = this.problem;
    // What was found below is not kept: a file may have come or gone since.
    for (const root of this.roots) this.machine.invalidate(root.directory);
    const known = new Set<string>();
    const visit = (node: Node): void => {
      known.add(node.directory);
      node.children.forEach(visit);
    };
    trees.forEach(visit);
    const found: Node[] = [];
    try {
      for (const top of this.roots) {
        if (top.state !== "workspace") continue;
        const below = await this.machine.workspaces(top.directory);
        for (const path of below) {
          const directory = resolve(top.directory, path);
          if (known.has(directory)) continue;
          known.add(directory);
          found.push(await workspace(`${directory}/${FILE}`, files));
        }
      }
    } catch (error) {
      // Said by the row at the top, with what was found all the same.
      this.problem ??= (error as Error).message;
    }
    if (found.length === 0 && this.problem === before) return;
    this.roots = forest([...trees, ...found]);
    await this.keys();
    this.changed.fire(undefined);
  }

  /** Where to look: the folders of the window, or the folders of the rbm.toml files that are open. */
  private folders(): string[] {
    const found = (vscode.workspace.workspaceFolders ?? []).map(
      (folder) => folder.uri.path,
    );
    for (const document of vscode.workspace.textDocuments) {
      if (!isConfig(document) || document.uri.scheme !== "file") continue;
      if (!found.includes(directoryOf(document)))
        found.push(directoryOf(document));
    }
    return found.map((path) => resolve(path, ""));
  }

  /** What the window has, for the menus to know. */
  private async keys(): Promise<void> {
    const nodes = this.walk();
    await Promise.all([
      vscode.commands.executeCommand(
        "setContext",
        "rbm.workspace",
        nodes.length > 0,
      ),
      vscode.commands.executeCommand(
        "setContext",
        "rbm.services",
        this.services().length > 0,
      ),
      vscode.commands.executeCommand(
        "setContext",
        "rbm.submodules",
        nodes.some((node) => node.children.length > 0),
      ),
    ]);
  }

  /** Every workspace of the family that reads, the roots first. */
  walk(): Node[] {
    const out: Node[] = [];
    const visit = (node: Node): void => {
      if (node.state === "workspace") out.push(node);
      node.children.forEach(visit);
    };
    this.roots.forEach(visit);
    return out;
  }

  /** Every service of the family, with what it is doing. */
  services(): ServiceItem[] {
    return this.walk().flatMap((node) =>
      node.services.map((service) => ({
        kind: "service" as const,
        node,
        service,
        state: this.stateOf(node, service.name),
      })),
    );
  }

  /** What systemd says of a service: by its file and name, or by its name where only one workspace has it. */
  stateOf(node: Node, name: string): ServiceStatus | null {
    const snapshot = this.status();
    return (
      snapshot.services.get(key(node.file, name)) ??
      snapshot.named.get(name) ??
      null
    );
  }

  /** The directories `rbm status` reads from: one for each workspace a folder of the window is in. */
  polls(): string[] {
    const directories = this.walk().map((node) => node.directory);
    return [...this.own].filter((own) => directories.includes(own));
  }

  /** Whether a directory is one of the family. */
  knows(directory: string): Node | undefined {
    return this.walk().find(
      (node) => node.directory === resolve(directory, ""),
    );
  }

  /** Whether the view is shown in the panel. */
  get shown(): boolean {
    return this.view.visible;
  }

  /** The view was shown or hidden. */
  get onDidChangeVisibility(): vscode.Event<vscode.TreeViewVisibilityChangeEvent> {
    return this.view.onDidChangeVisibility;
  }

  /** Says that what the services are doing changed, for the rows to say it. */
  redraw(): void {
    this.changed.fire(undefined);
  }

  getChildren(item?: Item): Item[] {
    if (!item) {
      // What is missing, rbm or a rbm that reads `--json`, is said at the top; a family that cannot be read, here.
      const items: Item[] = [];
      const found = this.binary();
      if (found && !found.json)
        items.push(
          notice(
            "old",
            `rbm ${found.version} has no --json`,
            "the view and the buttons read it",
            "warning",
            "The rbm on this machine is older than what this extension reads. Its commands still run; what the services are doing is not shown. Pick this to install the latest release for the whole system.",
            "rbm.install",
          ),
        );
      if (this.problem)
        items.push(
          notice(
            "problem",
            "The workspaces could not be read",
            this.problem,
            "error",
            "Read the files again.",
            "rbm.refresh",
          ),
        );
      items.push(
        ...this.roots.map((node): Item => ({
          kind: "workspace",
          node,
          own: this.own.has(node.directory),
        })),
      );
      return items;
    }
    if (item.kind !== "workspace") return [];
    return [
      ...item.node.services.map((service): Item => ({
        kind: "service",
        node: item.node,
        service,
        state: this.stateOf(item.node, service.name),
      })),
      ...item.node.children.map((node): Item => ({
        kind: "workspace",
        node,
        own: this.own.has(node.directory),
      })),
    ];
  }

  getTreeItem(item: Item): vscode.TreeItem | Thenable<vscode.TreeItem> {
    if (item.kind === "notice") {
      const tree = new vscode.TreeItem(
        item.label,
        vscode.TreeItemCollapsibleState.None,
      );
      tree.id = item.id;
      tree.description = item.detail;
      tree.tooltip = item.tooltip;
      tree.iconPath = new vscode.ThemeIcon(item.icon);
      tree.contextValue = "notice";
      tree.command = { command: item.command, title: item.label };
      return tree;
    }
    if (item.kind === "workspace") return this.ofWorkspace(item.node, item.own);
    return this.ofService(item);
  }

  private ofWorkspace(node: Node, own: boolean): vscode.TreeItem {
    const name =
      node.directory
        .split("/")
        .filter((part) => part !== "")
        .at(-1) ?? "/";
    const open = node.children.length + node.services.length > 0;
    const tree = new vscode.TreeItem(
      name,
      open
        ? own
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None,
    );
    tree.id = node.directory;
    // Registered by the file above, or standing under it without being known of there.
    const child = node.entry !== null;
    const stray = !child && node.depth > 0;
    const words: string[] = [];
    if (node.entry !== null) words.push(node.entry);
    else if (stray) words.push("not registered");
    if (node.state !== "workspace")
      words.push(node.state === "missing" ? "no rbm.toml" : "cannot be read");
    else {
      const count = node.file
        ? this.status().workspaces.get(directory(node.file))
        : undefined;
      const running = count ? `${count.active}/${count.services} running` : "";
      words.push(
        count
          ? [running, count.unhealthy > 0 ? `${count.unhealthy} unhealthy` : ""]
              .filter((word) => word !== "")
              .join(", ")
          : node.services.length === 0
            ? "no services"
            : `${node.services.length} service${node.services.length === 1 ? "" : "s"}`,
      );
    }
    tree.description = words.join(" · ");
    if (node.state === "missing")
      tree.iconPath = new vscode.ThemeIcon(
        "error",
        new vscode.ThemeColor("testing.iconFailed"),
      );
    else if (node.state === "unreadable")
      tree.iconPath = new vscode.ThemeIcon(
        "warning",
        new vscode.ThemeColor("testing.iconErrored"),
      );
    else
      tree.iconPath = new vscode.ThemeIcon(
        own ? "root-folder" : stray ? "folder-library" : "folder",
      );
    tree.contextValue =
      node.state === "workspace"
        ? `workspace${child ? " child" : ""}${own ? " own" : ""}${stray ? " unregistered" : ""}`
        : `submodule ${node.state}`;
    tree.tooltip = this.tooltipOf(node);
    tree.command = {
      command: "rbm.openConfig",
      title: "Open rbm.toml",
      arguments: [node.directory],
    };
    return tree;
  }

  private tooltipOf(node: Node): vscode.MarkdownString {
    const tooltip = new vscode.MarkdownString();
    const name =
      node.directory
        .split("/")
        .filter((part) => part !== "")
        .at(-1) ?? "/";
    tooltip.appendMarkdown(`**${name}**`);
    if (node.entry !== null)
      tooltip.appendMarkdown(
        ` — registered as \`${node.entry}\` in the file above`,
      );
    else if (node.depth > 0)
      tooltip.appendMarkdown(
        " — not registered in the file above, which leaves its services alone",
      );
    tooltip.appendText("\n");
    if (node.file) tooltip.appendMarkdown(`\`${node.file}\``);
    if (node.state === "missing")
      tooltip.appendMarkdown("\n\nNo rbm.toml is in this directory.");
    if (node.error)
      tooltip.appendMarkdown(`\n\nIt cannot be read: ${node.error}`);
    if (node.services.length > 0)
      tooltip.appendMarkdown(
        `\n\n${node.services.length} service${node.services.length === 1 ? "" : "s"}: ${node.services.map((service) => service.name).join(", ")}`,
      );
    if (node.children.length > 0)
      tooltip.appendMarkdown(
        `\n\n${node.children.length} registered below: ${node.children.map((child) => child.entry ?? child.directory).join(", ")}`,
      );
    return tooltip;
  }

  private ofService(item: ServiceItem): vscode.TreeItem {
    const { node, service, state } = item;
    const tree = new vscode.TreeItem(
      service.name,
      vscode.TreeItemCollapsibleState.None,
    );
    tree.id = `${node.directory}|${service.name}`;
    tree.description = said(state);
    const kept =
      state && (state.start === "manual" || state.stop === "manual")
        ? " manual"
        : "";
    tree.contextValue = `service ${stateWord(state)}${kept}`;
    const icon = (id: string, color: string): vscode.ThemeIcon =>
      new vscode.ThemeIcon(id, new vscode.ThemeColor(color));
    // Running and failing its check is not passed: orange, as a test that errs.
    const unhealthy = state?.health?.status === "unhealthy";
    tree.iconPath =
      !state || state.state === "inactive"
        ? icon("circle-outline", "testing.iconUnset")
        : state.state === "restarting"
          ? icon("sync", "testing.iconQueued")
          : state.state === "active"
            ? unhealthy
              ? icon("circle-filled", "testing.iconErrored")
              : icon("circle-filled", "testing.iconPassed")
            : state.state === "failed"
              ? icon("circle-filled", "testing.iconFailed")
              : state.state === "changing"
                ? icon("sync", "testing.iconQueued")
                : icon("circle-outline", "testing.iconSkipped");
    const tooltip = new vscode.MarkdownString();
    tooltip.appendMarkdown(`**${service.name}**`);
    if (state?.description ?? service.description)
      tooltip.appendMarkdown(` — ${state?.description ?? service.description}`);
    tooltip.appendText("\n");
    tooltip.appendMarkdown(`\`rbm start ${service.name}\``);
    if (state?.command ?? service.command)
      tooltip.appendMarkdown(
        `\n\n\`${(state?.command ?? service.command)?.replace(/`/g, "\\`")}\``,
      );
    if (state) {
      // What the manager says: the state, how long, how the last run ended, how often it was started again.
      const up = upFor(state.activeForSeconds);
      const ended = [
        exitWord(state),
        state.restarts === 1
          ? "restarted once"
          : state.restarts !== null && state.restarts > 1
            ? `restarted ${state.restarts} times`
            : null,
      ].filter((word) => word !== null);
      tooltip.appendMarkdown(
        `\n\n${state.unit}: ${stateWord(state)}${state.subState ? ` (${state.subState})` : ""}${state.unitFileState ? `, ${state.unitFileState}` : ""}${up ? `, up ${up}` : ""}${ended.length > 0 ? `, ${ended.join(", ")}` : ""}`,
      );
      // What its check says, where the service has one.
      if (state.health) {
        const said =
          state.health.status === "healthy"
            ? "Healthy"
            : state.health.status === "starting"
              ? "Becoming healthy"
              : `Unhealthy${state.health.failing.length > 0 ? `: ${state.health.failing.join("; ")}` : ""}`;
        tooltip.appendMarkdown(`\n\n${said}`);
      }
      if (state.hint) tooltip.appendMarkdown(`\n\n${state.hint}`);
    }
    const requires = state?.requires ?? service.requires;
    if (requires.length > 0)
      tooltip.appendMarkdown(`\n\nRequires: ${requires.join(", ")}`);
    if (node.file)
      tooltip.appendMarkdown(`\n\n\`${node.file}:${service.line + 1}\``);
    tree.tooltip = tooltip;
    tree.command = {
      command: "rbm.openConfig",
      title: "Open rbm.toml",
      arguments: [node.directory, service.line],
    };
    return tree;
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.view.dispose();
    this.listening.forEach((disposable) => disposable.dispose());
  }
}
