/**
 * The extension: rbm.toml as a language of its own, and rbm at hand for it, in
 * this window and over Remote-SSH on the server, where the extension host runs.
 */

import * as vscode from "vscode";
import { DebugAdapterInlineImplementation } from "vscode";
import { Binary, type Rbm } from "./cli/binary.ts";
import { Runner } from "./cli/run.ts";
import { AddWizard } from "./commands/add.ts";
import { Targets } from "./commands/common.ts";
import { Doctor } from "./commands/doctor.ts";
import { Environment } from "./commands/environment.ts";
import { Init } from "./commands/init.ts";
import { ServiceCommands } from "./commands/service.ts";
import { ServiceSettings } from "./commands/settings.ts";
import { Settings } from "./commands/set.ts";
import { BuildDefaults } from "./commands/set-build.ts";
import { Wsl } from "./commands/set-wsl.ts";
import { Submodules } from "./commands/submodule.ts";
import type { Tools } from "./commands/tools.ts";
import { Window } from "./commands/window.ts";
import { WorkspaceCommands } from "./commands/workspace.ts";
import { Session } from "./debug/adapter.ts";
import { Configurations, directoryOf } from "./debug/configs.ts";
import { launchOf, TYPE } from "./debug/launch.ts";
import { followSessions } from "./debug/sessions.ts";
import { Reload } from "./dev/reload.ts";
import { Lenses } from "./providers/codelens.ts";
import { Completion, TRIGGERS } from "./providers/completion.ts";
import { Diagnostics } from "./providers/diagnostics.ts";
import { Format } from "./providers/format.ts";
import { Hover } from "./providers/hover.ts";
import { Machine } from "./providers/machine.ts";
import { LANGUAGE, forget, isConfig } from "./providers/model.ts";
import { OutlineView } from "./providers/outline.ts";
import { Bar } from "./view/bar.ts";
import { key, Status } from "./view/status.ts";
import { Tree } from "./view/tree.ts";

/** How often the services are asked what they are doing while nobody looks at the view or at an rbm.toml, and only the status bar counts them. */
const RELUCTANT = 30;

/** Where the language has its providers. */
const RBM_TOML: vscode.DocumentSelector = { language: LANGUAGE };

/** A context key of the window, set without waiting for it. */
function say(key: string, value: unknown): void {
  void vscode.commands.executeCommand("setContext", key, value);
}

/** The version of a rbm that has no `--json`, which this extension reads; null where all is well. */
function oldOf(found: Rbm | null): string | null {
  return found && !found.json ? found.version : null;
}

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel("RBM", { log: true });
  const machine = new Machine();
  const binary = new Binary();
  const runner = new Runner(() => binary.current, log);
  const status: Status = new Status(runner, () =>
    // A rbm without `--json` is not asked: it would refuse every few seconds.
    binary.current?.json === true ? tree.polls() : [],
  );
  const tree: Tree = new Tree(
    () => status.snapshot,
    machine,
    () => binary.current,
  );
  const bar = new Bar();
  const lenses = new Lenses(
    () => binary.current?.json === true,
    (file, name) => {
      const snapshot = status.snapshot;
      // By the file that declares it, or by its name where only one workspace has it.
      return (
        snapshot.services.get(key(file, name)) ??
        snapshot.named.get(name) ??
        null
      );
    },
  );
  const tools: Tools = {
    runner,
    log,
    binary: () => binary.current,
    tree,
    lines: () =>
      vscode.workspace.getConfiguration("rbm.logs").get("lines", 100),
  };

  const targets = new Targets(tree);
  const services = new ServiceCommands(tools, targets);
  const spaces = new WorkspaceCommands(tools, targets);
  const wizard = new AddWizard(tools, targets);
  const submodules = new Submodules(tools, targets, machine);
  const environment = new Environment(tree);
  const serviceSettings = new ServiceSettings(tree);
  const init = new Init(tools);
  const settings = new Settings(tools);
  const buildDefaults = new BuildDefaults(tools);
  const wsl = new Wsl(tools);
  const doctor = new Doctor(tools, targets);
  const panel = new Window(tools, status, binary);
  const outline = new OutlineView();

  /** Asks what the services are doing, as often as is worth it now. */
  const pace = (): void => {
    const configuration = vscode.workspace.getConfiguration("rbm");
    const seconds = configuration.get("refreshIntervalSeconds", 5);
    // The view is looked at, or an rbm.toml is: the buttons above a service go by what it is doing. Only the status bar counts: less often.
    const looking =
      tree.shown ||
      vscode.window.visibleTextEditors.some((editor) =>
        isConfig(editor.document),
      );
    status.pace(
      looking || !configuration.get("statusBar.enabled", true)
        ? seconds
        : Math.max(seconds, RELUCTANT),
    );
  };

  /** Says in the status bar what the services are doing; nothing without rbm. */
  const counted = (): void =>
    bar.update(
      status.snapshot,
      binary.current === null ? 0 : tree.walk().length,
      oldOf(binary.current),
    );

  /** rbm found on this machine, or not: the window says which. */
  const settled = (found: Rbm | null): void => {
    lenses.refresh();
    say("rbm.installed", found !== null);
    tree.redraw();
    counted();
  };

  context.subscriptions.push(
    log,
    runner,
    status,
    tree,
    bar,
    new Diagnostics(),
    vscode.languages.registerCompletionItemProvider(
      RBM_TOML,
      new Completion(machine),
      ...TRIGGERS,
    ),
    vscode.languages.registerHoverProvider(RBM_TOML, new Hover()),
    // The outline and what folds away read the file the same way.
    vscode.languages.registerDocumentSymbolProvider(RBM_TOML, outline),
    vscode.languages.registerFoldingRangeProvider(RBM_TOML, outline),
    vscode.languages.registerDocumentRangeFormattingEditProvider(
      RBM_TOML,
      new Format(),
    ),
    vscode.languages.registerDocumentFormattingEditProvider(
      RBM_TOML,
      new Format(),
    ),
    vscode.languages.registerCodeLensProvider(RBM_TOML, lenses),
    vscode.commands.registerCommand("rbm.service.start", services.start),
    vscode.commands.registerCommand("rbm.service.stop", services.stop),
    vscode.commands.registerCommand("rbm.service.restart", services.restart),
    vscode.commands.registerCommand("rbm.service.logs", services.logs),
    vscode.commands.registerCommand("rbm.service.enable", services.enable),
    vscode.commands.registerCommand("rbm.service.disable", services.disable),
    vscode.commands.registerCommand(
      "rbm.service.edit",
      serviceSettings.edit,
      serviceSettings,
    ),
    vscode.commands.registerCommand("rbm.services.apply", spaces.apply),
    vscode.commands.registerCommand(
      "rbm.services.writeUnits",
      spaces.writeUnits,
    ),
    vscode.commands.registerCommand("rbm.services.uninstall", spaces.uninstall),
    vscode.commands.registerCommand("rbm.services.build", spaces.build),
    vscode.commands.registerCommand("rbm.services.prune", spaces.prune),
    vscode.commands.registerCommand("rbm.init", init.create, init),
    vscode.commands.registerCommand("rbm.add", wizard.add, wizard),
    vscode.commands.registerCommand(
      "rbm.environment.add",
      environment.add,
      environment,
    ),
    vscode.commands.registerCommand("rbm.submodule.add", submodules.register),
    vscode.commands.registerCommand(
      "rbm.submodule.remove",
      submodules.unregister,
    ),
    vscode.commands.registerCommand(
      "rbm.submodule.registerHere",
      submodules.registerHere,
    ),
    vscode.commands.registerCommand(
      "rbm.submodule.unregisterHere",
      submodules.unregisterHere,
    ),
    vscode.commands.registerCommand("rbm.set", settings.set),
    vscode.commands.registerCommand("rbm.set.build", buildDefaults.set),
    vscode.commands.registerCommand("rbm.set.wsl", wsl.turnOn),
    vscode.commands.registerCommand("rbm.doctor", doctor.check, doctor),
    vscode.commands.registerCommand("rbm.upgrade", panel.upgrade),
    vscode.commands.registerCommand("rbm.install", panel.install),
    vscode.commands.registerCommand("rbm.refresh", panel.refresh),
    vscode.commands.registerCommand("rbm.openConfig", panel.openConfig),
    vscode.commands.registerCommand("rbm.showOutput", panel.showOutput),
    vscode.debug.registerDebugConfigurationProvider(
      TYPE,
      new Configurations(tree),
    ),
    vscode.debug.registerDebugAdapterDescriptorFactory(TYPE, {
      createDebugAdapterDescriptor(
        session: vscode.DebugSession,
      ): vscode.DebugAdapterDescriptor {
        const directory = directoryOf(
          session.configuration,
          session.workspaceFolder,
          tree,
        );
        return new DebugAdapterInlineImplementation(
          new Session(
            launchOf(session.configuration, directory, tools.lines()),
            runner,
          ),
        );
      },
    }),
    binary.onDidChange(settled),
    runner.onDidRun(() => void status.refresh()),
    // What the services are doing changed: the rows say it, and so do the buttons above them.
    status.onDidChange(() => {
      tree.redraw();
      counted();
      lenses.refresh();
    }),
    tree.onDidChangeVisibility(pace),
    vscode.window.onDidChangeVisibleTextEditors(pace),
    vscode.window.onDidChangeActiveTextEditor(pace),
    ...followSessions(),
    // `scripts/dev.sh` writes the marker after installing a build over this one.
    new Reload(context.extensionPath, (what) => {
      log.info(
        what === "restart"
          ? "a new build was installed: restarting the extension host"
          : "a new build was installed: reloading the window",
      );
      void vscode.commands.executeCommand(
        what === "restart"
          ? "workbench.action.restartExtensionHost"
          : "workbench.action.reloadWindow",
      );
    }),
    vscode.workspace.onDidChangeConfiguration((change) => {
      if (change.affectsConfiguration("rbm.binaryPath")) void binary.refresh();
      if (
        change.affectsConfiguration("rbm.refreshIntervalSeconds") ||
        change.affectsConfiguration("rbm.statusBar.enabled")
      )
        pace();
      if (change.affectsConfiguration("rbm.codeLens.enabled")) lenses.refresh();
    }),
    vscode.workspace.onDidCloseTextDocument(forget),
  );

  pace();
  void binary
    .refresh()
    .then(async (found) => {
      settled(found);
      say("rbm.checked", true);
      await tree.build();
      await status.refresh();
    })
    .catch((error: unknown) =>
      log.error(`rbm could not be looked for: ${(error as Error).message}`),
    );
}
