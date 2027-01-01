/**
 * `rbm doctor` from a list: the machine and the file checked, each line with
 * what to do about it, and Apply offered where a unit is not installed.
 */

import * as vscode from "vscode";
import { type Outcome } from "../cli/run.ts";
import { type Check, readDoctor } from "../rbm/json.ts";
import { ready, report, where } from "./common.ts";
import type { Targets } from "./common.ts";
import type { Tools } from "./tools.ts";

/** How long the checks may take: they run the commands of the services. */
const PATIENCE = 120_000;

/** How rbm ends where a check is an error: the document says which. */
const FAILED = 101;

/** What a check's icon is by what it says. */
const ICON: Record<Check["status"], string> = {
  ok: "$(pass)",
  warning: "$(warning)",
  error: "$(error)",
};

interface Row extends vscode.QuickPickItem {
  check: Check;
}

/** The name of a directory, as a command says it. */
function called(directory: string): string {
  return (
    directory
      .split("/")
      .filter((part) => part !== "")
      .at(-1) ?? "/"
  );
}

export class Doctor {
  constructor(
    private readonly tools: Tools,
    private readonly targets: Targets,
  ) {}

  check = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const directory =
      where(args).directory ?? (await this.targets.workspace(args));
    if (!directory) return;
    // The checks change nothing and ask nothing: no root.
    const outcome: Outcome = await this.tools.runner.run(["doctor", "--json"], {
      cwd: directory,
      title: `rbm doctor in ${called(directory)}`,
      timeout: PATIENCE,
    });
    if (outcome.code !== 0 && outcome.code !== FAILED) {
      await report(outcome, "doctor", this.tools.log);
      return;
    }
    let doctor: ReturnType<typeof readDoctor> | null = null;
    try {
      doctor = readDoctor(outcome.out);
    } catch (error) {
      // Nothing to read, and rbm said itself what was wrong: its words, as any refusal.
      if (outcome.err.trim() !== "") {
        await report(outcome, "doctor", this.tools.log);
        return;
      }
      void vscode.window
        .showErrorMessage((error as Error).message, "Show Output")
        .then((choice) => {
          if (choice) this.tools.log.show();
        });
    }
    if (!doctor) return;
    const { ok, warnings, errors } = doctor.summary;
    const said = `${ok} ok${warnings > 0 ? `, ${warnings} warnings` : ""}${errors > 0 ? `, ${errors} errors` : ""}`;
    const picked = await vscode.window.showQuickPick<Row>(
      doctor.checks.map((check) => ({
        label: `${ICON[check.status]} ${check.name}`,
        description: check.message,
        detail: check.help ?? "",
        check,
      })),
      {
        title: `rbm doctor: ${said}`,
        placeHolder: "The machine and the file, checked",
        matchOnDescription: true,
        matchOnDetail: true,
      },
    );
    if (!picked) return;
    const { check } = picked;
    // What to do about it is done from here where it is `rbm apply`, which needs no service named.
    const apply = check.help?.includes("rbm apply") ?? false;
    const choice = await vscode.window.showInformationMessage(
      `${check.name}: ${check.message}${check.help ? `. ${check.help[0].toUpperCase()}${check.help.slice(1)}` : ""}`,
      ...(apply ? ["Apply"] : []),
      "Show Output",
    );
    if (choice === "Apply")
      await vscode.commands.executeCommand("rbm.services.apply", directory);
    else if (choice === "Show Output") this.tools.log.show();
  };
}
