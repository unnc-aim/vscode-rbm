/**
 * Adding a variable to the environment of rbm.toml. The extension writes the
 * file itself, as its author would: into the inline table that is there, or
 * on a dotted line when the file writes its variables so. rbm is not asked.
 */

import * as vscode from "vscode";
import {
  addDefaults,
  addVariable,
  setValue,
  variableIn,
  variablesOf,
} from "../rbm/edit.ts";
import type { Edit } from "../rbm/format.ts";
import {
  defaultScopes,
  type RbmFile,
  read,
  type Scope,
  scopesOf,
  serviceLine,
} from "../rbm/file.ts";
import { isVariableName } from "../rbm/schema.ts";
import { literal, scalar } from "../toml/scan.ts";
import { rangeOf } from "../providers/model.ts";
import type { Tree } from "../view/tree.ts";
import { named, opened } from "./common.ts";

/** What a scope is called in a question. */
function called(scope: Scope): string {
  if (scope.name === "default" || scope.name === "default.environment")
    return "[default]";
  if (scope.inline) return "this service";
  return `[${scope.name}]`;
}

/** The scope the cursor is in: `[default]`, a service, or a table of variables. */
function scopeAt(file: RbmFile, offset: number): Scope | null {
  const within = (scope: Scope): boolean =>
    scope.span.start <= offset && offset <= scope.end;
  for (const scope of defaultScopes(file)) if (within(scope)) return scope;
  for (const service of file.services)
    for (const scope of scopesOf(service)) if (within(scope)) return scope;
  return null;
}

interface Choice extends vscode.QuickPickItem {
  scope: Scope | null;
}

export class Environment {
  constructor(private readonly tree: Tree) {}

  /** `rbm.environment.add`: where a button names the scope, or the cursor is in one. */
  async add(...args: unknown[]): Promise<void> {
    const document = await opened(args, this.tree);
    if (!document) return;
    const file = read(document.getText());
    const scope = await this.scopeOf(document, file, named(args, 1));
    if (scope === undefined) return;
    const name = await this.nameOf(scope);
    if (name === undefined) return;
    const value = await this.valueOf(file, scope, name);
    if (value === undefined) return;
    await this.write(document, file, scope, name, value);
  }

  /** The scope to write in: the one a button names, the one the cursor is in, or the one picked. Undefined when nothing is chosen. */
  private async scopeOf(
    document: vscode.TextDocument,
    file: RbmFile,
    told?: string,
  ): Promise<Scope | null | undefined> {
    if (told === "default") return defaultScopes(file)[0] ?? null;
    if (told?.startsWith("service@")) {
      const service = file.services.find(
        (one) =>
          serviceLine(file, one) === Number(told.slice("service@".length)),
      );
      if (service) return service.scope;
    }
    const editor = vscode.window.activeTextEditor;
    if (editor?.document === document) {
      const scope = scopeAt(file, document.offsetAt(editor.selection.active));
      if (scope) return scope;
    }
    if (file.defaults === null && file.services.length === 0) {
      void vscode.window
        .showInformationMessage(
          "This rbm.toml has neither a [default] table nor a service: add a service first.",
          "Add a Service",
        )
        .then((choice) => {
          if (choice) void vscode.commands.executeCommand("rbm.add");
        });
      return undefined;
    }
    const choices: Choice[] = [
      {
        label: "$(settings) [default]",
        description: file.defaults
          ? "every service, unless one of them says otherwise"
          : "every service; the table is made",
        scope: file.defaults,
      },
      ...file.services.map((service): Choice => ({
        label: `$(rocket) ${service.name?.value?.text ?? "a service without a name"}`,
        description: service.command?.value?.text ?? "",
        scope: service.scope,
      })),
    ];
    return (
      await vscode.window.showQuickPick(choices, {
        title: "RBM: environment",
        placeHolder: "Add the variable to which environment?",
      })
    )?.scope;
  }

  /** The name of the variable, checked as the environment takes it. */
  private async nameOf(scope: Scope | null): Promise<string | undefined> {
    return vscode.window.showInputBox({
      title: "Add Environment Variable",
      prompt: `The variable, for ${scope ? called(scope) : "[default]"}`,
      placeHolder: "ROS_DOMAIN_ID",
      ignoreFocusOut: true,
      validateInput: (text) =>
        isVariableName(text)
          ? undefined
          : "Letters, digits and `_`, starting with a letter or `_`",
    });
  }

  /** The value of the variable, with what it has already when it does. */
  private async valueOf(
    file: RbmFile,
    scope: Scope | null,
    name: string,
  ): Promise<string | undefined> {
    const own = scope ? variableIn(scope, name) : undefined;
    // A service says what `[default]` says, and more: the value it inherits is where the new one starts.
    const inherited =
      scope && scope !== file.defaults
        ? variablesOf(defaultScopes(file)).get(name)
        : undefined;
    const prompt = own?.value
      ? `Changes the value it has here: ${own.value.raw}`
      : inherited !== undefined
        ? `[default] says ${inherited}; this is in its place`
        : "A string, an integer or a boolean, as TOML writes it";
    return vscode.window.showInputBox({
      title: `Add Environment Variable: ${name}`,
      prompt,
      value: own?.value
        ? (scalar(own.value) ?? own.value.raw)
        : (inherited ?? ""),
      ignoreFocusOut: true,
    });
  }

  /** Puts the variable where the file has its kind. */
  private async write(
    document: vscode.TextDocument,
    file: RbmFile,
    scope: Scope | null,
    name: string,
    value: string,
  ): Promise<void> {
    const pair = `${name} = ${literal(value)}`;
    const edits: Edit[] = [];
    if (scope === null)
      edits.push(addDefaults(file, `environment = { ${pair} }`));
    else {
      const leaf = variableIn(scope, name);
      const set = leaf?.value ? setValue(leaf, value) : null;
      edits.push(...(set ? [set] : addVariable(file, scope, name, value)));
    }
    // Changes in one file are made from the end, so that what stands before them stays where it is.
    edits.sort((a, b) => b.span.start - a.span.start);
    const edit = new vscode.WorkspaceEdit();
    for (const { span, text } of edits)
      edit.replace(document.uri, rangeOf(document, file, span), text);
    if (await vscode.workspace.applyEdit(edit)) {
      const line = document.positionAt(edits[edits.length - 1].span.start).line;
      await vscode.window.showTextDocument(document, {
        selection: new vscode.Range(line, 0, line, 0),
      });
    }
  }
}
