/**
 * The status bar: how many services of the family are running, with another
 * color when one of them failed. Picked, it shows the services.
 */

import * as vscode from "vscode";
import type { Snapshot } from "./status.ts";

export class Bar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      "rbm.status",
      vscode.StatusBarAlignment.Left,
      200,
    );
    this.item.command = "rbm.services.focus";
  }

  /** Says what the services are doing; hidden without a workspace, and when switched off. `old` is the version of a rbm without `--json`, whose services are not read. */
  update(snapshot: Snapshot, workspaces: number, old: string | null): void {
    if (
      !vscode.workspace
        .getConfiguration("rbm.statusBar")
        .get("enabled", true) ||
      workspaces === 0
    ) {
      this.item.hide();
      return;
    }
    const services = [...snapshot.services.values()];
    const count = (state: string): number =>
      services.filter((service) => service.state === state).length;
    const active = count("active");
    // Counted as rbm counts: a service the manager starts again among the failed.
    const restarting = count("restarting");
    const failed = count("failed") + restarting;
    const changing = count("changing");
    const unhealthy = services.filter(
      (service) => service.health?.status === "unhealthy",
    ).length;
    const total = services.length;
    this.item.command = "rbm.services.focus";
    if (old !== null) {
      this.item.text = "$(warning) RBM";
      this.item.tooltip = `rbm ${old} has no --json, so what the services are doing is not read. Pick to install the latest release.`;
      this.item.command = "rbm.install";
      this.item.backgroundColor = undefined;
    } else if (snapshot.problem && total === 0) {
      this.item.text = "$(rocket) RBM ?";
      this.item.tooltip = `rbm status could not be read: ${snapshot.problem}`;
      this.item.backgroundColor = undefined;
    } else if (failed > 0) {
      this.item.text = `$(error) RBM ${active}/${total} (${failed} failed)`;
      this.item.tooltip = `${active} of ${total} services running, ${failed} failed${restarting > 0 ? `, ${restarting} of them restarting` : ""}${unhealthy > 0 ? `, ${unhealthy} unhealthy` : ""}. Show the services.`;
      this.item.backgroundColor = new vscode.ThemeColor(
        "statusBarItem.errorBackground",
      );
    } else if (changing > 0) {
      this.item.text = `$(sync~spin) RBM ${active}/${total}`;
      this.item.tooltip = `${active} of ${total} services running, ${changing} changing${unhealthy > 0 ? `, ${unhealthy} unhealthy` : ""}. Show the services.`;
      this.item.backgroundColor = undefined;
    } else if (unhealthy > 0) {
      this.item.text = `$(warning) RBM ${active}/${total} (${unhealthy} unhealthy)`;
      this.item.tooltip = `${active} of ${total} services running, ${unhealthy} failing their health check. Show the services.`;
      this.item.backgroundColor = new vscode.ThemeColor(
        "statusBarItem.warningBackground",
      );
    } else {
      this.item.text = `$(rocket) RBM ${active}/${total}`;
      this.item.tooltip = `${active} of ${total} services running. Show the services.`;
      this.item.backgroundColor = undefined;
    }
    this.item.show();
  }

  dispose(): void {
    this.item.dispose();
  }
}
