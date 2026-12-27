/**
 * The settings of a service from a list: each one with what it has, its own
 * or what `[default]` gives it, changed by a value picked or typed and written
 * into rbm.toml where the service keeps it. The extension writes the file
 * itself, as its author would; rbm is asked only by the Apply it offers.
 */

import * as vscode from "vscode";
import { shortName } from "../rbm/edit.ts";
import {
  type RbmFile,
  type Service,
  scopesOf,
  serviceLine,
} from "../rbm/file.ts";
import {
  change,
  choicesOf,
  fallbackOf,
  refusalOf,
  type Row,
  rowsOf,
  written,
} from "../rbm/settings.ts";
import { model } from "../providers/model.ts";
import type { Tree } from "../view/tree.ts";
import { named, opened, where, write } from "./common.ts";

/** An answer: the text as TOML writes it, or null to take the setting out of the service. Undefined when the question was left. */
interface Answer {
  text: string | null;
}

/** How a setting is shown in the list. */
const SHOWN: Record<string, string> = {
  command: "$(terminal)",
  description: "$(note)",
  name: "$(tag)",
  start: "$(play)",
  stop: "$(debug-stop)",
  enable: "$(rocket)",
  requires: "$(link)",
  restart: "$(sync)",
  restart_sec: "$(watch)",
  user: "$(account)",
  group: "$(organization)",
  home: "$(home)",
  source_scripts: "$(file-code)",
  environment: "$(server-environment)",
};

interface Item extends vscode.QuickPickItem {
  row: Row | null;
}

interface Value extends vscode.QuickPickItem {
  text: string | null;
}

/** What a service is called in a title. */
function called(service: Service): string {
  return shortName(service) ?? "a service without a name";
}

export class ServiceSettings {
  constructor(private readonly tree: Tree) {}

  /** `rbm.service.edit`: the service a button or a row of the view names, the one at the cursor, or the one picked. */
  async edit(...args: unknown[]): Promise<void> {
    const document = await opened(args, this.tree);
    if (!document) return;
    const file = model(document);
    const service = await this.serviceOf(args, document, file);
    if (!service) return;
    const picked = await vscode.window.showQuickPick(
      this.itemsOf(file, service),
      {
        title: `Edit Service: ${called(service)}`,
        placeHolder: "Which setting?",
        matchOnDescription: true,
        matchOnDetail: true,
      },
    );
    const row = picked?.row;
    if (!row) return;
    // The variables have their own questions, the name then the value.
    if (row.setting.type === "map") {
      await vscode.commands.executeCommand(
        "rbm.environment.add",
        document.uri.toString(),
        `service@${serviceLine(file, service)}`,
      );
      return;
    }
    const answer = await this.answerOf(service, row);
    if (!answer) return;
    const edits = change(file, service, row.setting.name, answer.text);
    if (!(await write(document, file, edits))) return;
    await this.offer(document, service, row, answer.text);
  }

  /** The service: the one named by its line or its name, the one at the cursor, the only one, or the one picked. */
  private async serviceOf(
    args: unknown[],
    document: vscode.TextDocument,
    file: RbmFile,
  ): Promise<Service | undefined> {
    if (file.services.length === 0) {
      void vscode.window
        .showInformationMessage(
          "This rbm.toml declares no service yet. Add one with the RBM Services view.",
          "Add a Service",
        )
        .then((choice) => {
          if (choice) void vscode.commands.executeCommand("rbm.add");
        });
      return undefined;
    }
    const byLine = (line: number): Service | undefined =>
      file.services.find((one) => serviceLine(file, one) === line);
    const told = named(args, 1);
    const line = where(args).line;
    const named_ = told?.startsWith("service@")
      ? byLine(Number(told.slice("service@".length)))
      : told
        ? file.services.find(
            (one) => shortName(one) === told.replace(/\.service$/, ""),
          )
        : undefined;
    if (named_) return named_;
    if (line !== undefined) {
      const here = byLine(line);
      if (here) return here;
    }
    const editor = vscode.window.activeTextEditor;
    if (editor?.document === document) {
      const at = document.offsetAt(editor.selection.active);
      const here = file.services.find((one) =>
        scopesOf(one).some(
          (scope) => scope.span.start <= at && at <= scope.end,
        ),
      );
      if (here) return here;
    }
    if (file.services.length === 1) return file.services[0];
    const picked = await vscode.window.showQuickPick(
      file.services.map((service) => ({
        label: called(service),
        description: service.command?.value?.text ?? "",
        service,
      })),
      { title: "Edit Service", placeHolder: "Which service?" },
    );
    return picked?.service;
  }

  /** The settings of the service, each with what it has, under the heading of its group. */
  private itemsOf(file: RbmFile, service: Service): Item[] {
    const items: Item[] = [];
    for (const row of rowsOf(file, service)) {
      if (row.heading !== null)
        items.push({
          label: row.heading,
          kind: vscode.QuickPickItemKind.Separator,
          row: null,
        });
      items.push({
        label: `${SHOWN[row.setting.name] ?? "$(settings)"} ${row.setting.name}`,
        description:
          row.own ??
          (row.inherited === null
            ? fallbackOf(row.setting)
            : `${row.inherited}, from [default]`),
        detail: row.setting.doc,
        row,
      });
    }
    return items;
  }

  /** The new value of a setting: picked from the few it takes, or typed where anything may be. Null takes the setting out. */
  private async answerOf(
    service: Service,
    row: Row,
  ): Promise<Answer | undefined> {
    const { setting } = row;
    const name = called(service);
    const choices = choicesOf(setting);
    if (choices.length > 0) {
      const now = row.own ?? row.inherited;
      const items: Value[] = choices.map((one) => ({
        label: one.value,
        ...(one.value === now ? { description: "as it is" } : {}),
        detail: one.detail,
        text: written(setting, one.value),
      }));
      // What the service says itself may go: `[default]` says then, or rbm takes its own.
      if (row.own !== null)
        items.push({
          label: "$(close) Take it out of this service",
          description:
            row.inherited === null
              ? fallbackOf(setting)
              : `${row.inherited}, from [default]`,
          detail: "What `[default]` says applies then, else what rbm takes",
          text: null,
        });
      const picked = await vscode.window.showQuickPick(items, {
        title: `${name}: ${setting.name}`,
        placeHolder: `A new value for \`${setting.name}\``,
        matchOnDetail: true,
      });
      return picked ? { text: picked.text } : undefined;
    }
    const typed = await vscode.window.showInputBox({
      title: `${name}: ${setting.name}`,
      prompt: [
        setting.doc,
        row.own !== null
          ? "Empty takes it out of this service"
          : row.inherited === null
            ? ""
            : `[default] says ${row.inherited}; this is in its place`,
      ]
        .filter((word) => word !== "")
        .join("\n"),
      value: row.own ?? row.inherited ?? "",
      ignoreFocusOut: true,
      validateInput: (text) => refusalOf(setting, text),
    });
    return typed === undefined ? undefined : { text: written(setting, typed) };
  }

  /** Says what the file says now, and offers `rbm apply`, which brings it to the unit. */
  private async offer(
    document: vscode.TextDocument,
    service: Service,
    row: Row,
    text: string | null,
  ): Promise<void> {
    const what =
      text === null
        ? `${called(service)}: ${row.setting.name} taken out`
        : `${called(service)}: ${row.setting.name} = ${text}`;
    const choice = await vscode.window.showInformationMessage(
      `${what}. rbm apply brings it to the unit.`,
      "Apply",
    );
    if (choice)
      await vscode.commands.executeCommand(
        "rbm.services.apply",
        document.uri.toString(),
      );
  }
}
