/**
 * `rbm set colcon` and `rbm set catkin` from a list: the defaults of colcon
 * build for the user, and the configuration of catkin build for a workspace,
 * one option at a time, each written where the tool reads it at once.
 */

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { shellWord } from "../cli/line.ts";
import { ok, refusal } from "../cli/run.ts";
import {
  argvOf,
  isAName,
  offered,
  type Option,
  refusalOf,
  setNow,
  type Tool,
  typedOf,
} from "../rbm/defaults.ts";
import { called, report, ready } from "./common.ts";
import type { Targets } from "./common.ts";
import type { Tools } from "./tools.ts";

/** How the list of each tool speaks, and what it says when it wrote. */
const SAID: Record<
  Tool,
  {
    title: string;
    placeHolder: string;
    named: string;
    on: string;
    off: string;
    wrote: (what: string) => string;
    took: (what: string) => string;
    empty: string;
  }
> = {
  colcon: {
    title: "rbm set colcon",
    placeHolder: "Which default of colcon build?",
    named: "The name the option has in the file of defaults, without dashes",
    on: "write the option into the defaults",
    off: "take the option out of them",
    wrote: (what) => `Wrote ${what} into the defaults of colcon build`,
    took: (what) => `Took ${what} out of the defaults of colcon build`,
    empty: "empty takes the option out of the defaults",
  },
  catkin: {
    title: "rbm set catkin",
    placeHolder: "Which setting of catkin build?",
    named: "The name the key has in the file",
    on: "write the setting into the configuration of catkin",
    off: "back to what catkin starts with",
    wrote: (what) => `Wrote ${what} into the configuration of catkin build`,
    took: (what) => `Set ${what} back to what catkin starts with`,
    empty: "empty is what catkin starts with",
  },
};

/** What rbm says where this shell reads the defaults of the machine: only `--global` writes them. */
const MACHINE = /reads the defaults of the machine from/;

interface Choice extends vscode.QuickPickItem {
  value: string;
}

/** What was picked or typed for an option: `on`, `off` or what it takes; for another option, its name too. */
interface Given {
  value: string;
  name?: string;
}

export class BuildDefaults {
  constructor(
    private readonly tools: Tools,
    private readonly targets: Targets,
  ) {}

  /** The defaults of colcon build, where this user's colcon reads them. */
  colcon = (): Promise<void> => this.set("colcon", homedir());

  /** The configuration of catkin build of a workspace: the one the command was started in, or the one picked. */
  catkin = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (directory) await this.set("catkin", directory);
  };

  private async set(tool: Tool, directory: string): Promise<void> {
    if (!ready(this.tools.binary)) return;
    if (
      tool === "catkin" &&
      !existsSync(path.join(directory, ".catkin_tools"))
    ) {
      // Where catkin has not initialized the workspace, its configuration does: from then on the workspace is built with catkin.
      const choice = await vscode.window.showWarningMessage(
        `${called(directory)} is not a catkin workspace yet: writing its configuration makes catkin initialize it, and from then on rbm builds it with catkin, not with colcon. Continue?`,
        "Continue",
      );
      if (choice !== "Continue") return;
    }
    const now = await this.current(tool, directory);
    const picked = await vscode.window.showQuickPick(
      offered(tool, now).map((option) => ({
        label: option.label,
        description: option.description,
        option,
      })),
      {
        title: SAID[tool].title,
        placeHolder: SAID[tool].placeHolder,
        matchOnDescription: true,
      },
    );
    if (!picked) return;
    const given = await this.valueOf(tool, picked.option, now);
    if (given === undefined) return;
    const argv = argvOf(picked.option, given.value, given.name);
    // The command as it would be typed, for the notification while it runs.
    const line = (whole: boolean): string =>
      `rbm ${["set", tool, ...(whole ? ["--global"] : []), ...argv]
        .map(shellWord)
        .join(" ")}`;
    let outcome = await this.tools.runner.run(["set", tool, ...argv], {
      cwd: directory,
      title: line(false),
    });
    let whole = false;
    // A shell pointed at the file of the machine: only `--global` writes it, as root.
    if (outcome.code !== 0 && tool === "colcon" && MACHINE.test(outcome.err)) {
      const choice = await vscode.window.showWarningMessage(
        `rbm set colcon did not do: ${refusal(outcome).split("\n")[0]}`,
        "For the whole machine",
      );
      if (choice !== "For the whole machine") return;
      whole = true;
      outcome = await this.tools.runner.run(
        ["set", "colcon", "--global", ...argv],
        { cwd: directory, root: true, title: line(true) },
      );
    }
    const said = SAID[tool];
    const what = typedOf(picked.option, argv);
    const where = whole ? " of the whole machine" : "";
    await report(
      outcome,
      `set ${tool}`,
      this.tools.log,
      argv.at(-1) === "off"
        ? said.took(what) + where
        : said.wrote(what) + where,
    );
  }

  /** What the file says now, by option; nothing where it could not be read. */
  private async current(
    tool: Tool,
    directory: string,
  ): Promise<Map<string, string>> {
    const outcome = await this.tools.runner.ask(["set", tool], directory);
    return ok(outcome) ? setNow(outcome.out) : new Map();
  }

  /** The value the option is set to, picked or typed; undefined when a question was left. */
  private async valueOf(
    tool: Tool,
    option: Option,
    now: ReadonlyMap<string, string>,
  ): Promise<Given | undefined> {
    const said = SAID[tool];
    const set = now.get(option.flag);
    // A switch that stands alone is on, as an empty box would take it out: told apart by whether the file has the option at all.
    const off = set === undefined || set === "off";
    const shown = off ? "" : set;
    const title = `${said.title}: ${option.flag}`;
    // What is written now is said of the value that keeps it so.
    const asIs = (description: string, when: boolean): string =>
      when ? `${description}, as it is` : description;
    const pick = async (
      items: Choice[],
      placeHolder: string,
    ): Promise<Given | undefined> => {
      const picked = await vscode.window.showQuickPick(items, {
        title,
        placeHolder,
        matchOnDescription: true,
      });
      return picked ? { value: picked.value } : undefined;
    };
    const ask = async (
      prompt: string,
      value: string,
      validate: (text: string) => string | undefined,
    ): Promise<string | undefined> => {
      const typed = await vscode.window.showInputBox({
        title,
        prompt,
        value,
        ignoreFocusOut: true,
        validateInput: validate,
      });
      return typed?.trim();
    };
    const typed = (): Promise<Given | undefined> =>
      ask(`${option.doc}; ${said.empty}`, shown, (text) =>
        refusalOf(option, text),
      ).then((value) => (value === undefined ? undefined : { value }));
    switch (option.takes) {
      case "switch":
        return pick(
          [
            {
              label: "on",
              description: asIs(said.on, !off),
              value: "on",
            },
            {
              label: "off",
              description: asIs(said.off, off),
              value: "off",
            },
          ],
          "On or off?",
        );
      case "oneof":
        return pick(
          [
            ...(option.words ?? []).map((word, at): Choice => ({
              label: word,
              description: asIs(option.told?.[at] ?? "", set === word),
              value: word,
            })),
            {
              label: "off",
              description: asIs(said.off, off),
              value: "off",
            },
          ],
          option.ask ?? "Which?",
        );
      case "number":
      case "word":
      case "line":
      case "handlers":
      case "packages":
        return typed();
      case "pair": {
        // Another option: its name first, where it is not one of those set.
        const named = option.flag.slice("--option ".length);
        const name =
          named ||
          (await ask(said.named, "", (text) =>
            isAName(text) ? undefined : "A name, without dashes",
          ));
        if (name === undefined) return undefined;
        const value = now.get(`--option ${name}`);
        const answer = await ask(
          `${option.doc}; ${said.empty}`,
          value === "off" ? "" : (value ?? ""),
          (text) => refusalOf(option, text),
        );
        return answer === undefined ? undefined : { value: answer, name };
      }
    }
  }
}
