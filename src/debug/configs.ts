/**
 * The Run and Debug panel: a configuration to start, and one to stop, each
 * service of the family, offered where a launch.json says none yet; and a
 * service picked where a configuration names none.
 */

import * as vscode from "vscode";
import { contains } from "../rbm/family.ts";
import { pickService } from "../commands/common.ts";
import { actionOf, TYPE } from "./launch.ts";
import type { Tree } from "../view/tree.ts";

/** The workspace of a service as the view reads it: of more than one, that holding `folder` first. */
function workspaceOf(
  tree: Tree,
  service: unknown,
  folder: vscode.WorkspaceFolder | undefined,
): string | undefined {
  if (typeof service !== "string") return undefined;
  const known = tree.services().filter((item) => item.service.name === service);
  const here = known.find((item) =>
    folder ? contains(item.node.directory, folder.uri.path) : false,
  );
  return (here ?? known[0])?.node.directory;
}

/**
 * The directory rbm runs in for a configuration: the one it names, the
 * directory of the rbm.toml it names, the workspace of its service as the view
 * reads it, or the folder of its launch.json.
 */
export function directoryOf(
  config: vscode.DebugConfiguration,
  folder: vscode.WorkspaceFolder | undefined,
  tree: Tree,
): string {
  if (typeof config.directory === "string" && config.directory !== "")
    return config.directory;
  if (typeof config.config === "string" && config.config !== "") {
    const path = config.config.includes("://")
      ? vscode.Uri.parse(config.config).path
      : config.config;
    const cut = path.endsWith("/") ? path.slice(0, -1) : path;
    const at = cut.lastIndexOf("/");
    return at <= 0 ? "/" : cut.slice(0, at);
  }
  // The folder of the launch.json need not be a workspace: the service is run where its file is.
  return workspaceOf(tree, config.service, folder) ?? folder?.uri.path ?? ".";
}

/** `Start` or `Stop`, with a capital, as a name of the panel begins. */
function titled(action: string): string {
  return action[0].toUpperCase() + action.slice(1);
}

export class Configurations implements vscode.DebugConfigurationProvider {
  constructor(private readonly tree: Tree) {}

  /** A start and a stop for every service, for a launch.json that has nothing yet. */
  provideDebugConfigurations(): vscode.DebugConfiguration[] {
    return this.tree.services().flatMap(({ service, node }) => [
      {
        type: TYPE,
        request: "launch",
        name: `Start ${service.name}`,
        service: service.name,
        directory: node.directory,
      },
      {
        type: TYPE,
        request: "launch",
        name: `Stop ${service.name}`,
        service: service.name,
        action: "stop",
        directory: node.directory,
      },
    ]);
  }

  /** Where no service is named, one is picked; none picked ends the start before anything runs. */
  async resolveDebugConfiguration(
    folder: vscode.WorkspaceFolder | undefined,
    config: vscode.DebugConfiguration,
  ): Promise<vscode.DebugConfiguration | undefined> {
    if (typeof config.service !== "string" || config.service === "") {
      const picked = await pickService(this.tree);
      if (!picked) return undefined;
      config.service = picked.service.name;
    }
    // Where rbm runs: what the configuration says, or the workspace of the service as the view reads it.
    if (config.directory === undefined)
      config.directory = workspaceOf(this.tree, config.service, folder);
    if (typeof config.name !== "string" || config.name === "")
      config.name = `${titled(actionOf(config))} ${config.service}`;
    return config;
  }
}
