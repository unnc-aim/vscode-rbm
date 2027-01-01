/**
 * `rbm set build` from a list: the defaults of colcon build for the user, one
 * option at a time, each written into the file colcon reads at once.
 */

import { homedir } from "node:os";
import * as vscode from "vscode";
import { type Outcome, ok } from "../cli/run.ts";
import { report, ready } from "./common.ts";
import type { Tools } from "./tools.ts";

/** How an option takes its value. */
type Takes = "switch" | "executor" | "workers" | "line";

interface Option extends vscode.QuickPickItem {
  /** The option of `rbm set build`, without its dashes. */
  flag: string;
  takes: Takes;
  /** What it means, for the box its value is typed into. */
  doc: string;
}

const OPTIONS: Option[] = [
  {
    label: "$(link) --symlink-install",
    description: "link the sources instead of copying them",
    flag: "symlink-install",
    takes: "switch",
    doc: "Colcon links the sources instead of copying them",
  },
  {
    label: "$(split-horizontal) --merge-install",
    description: "one install prefix for every package",
    flag: "merge-install",
    takes: "switch",
    doc: "Colcon uses one install prefix for every package",
  },
  {
    label: "$(debug-continue) --continue-on-error",
    description: "go on with the other packages when one fails",
    flag: "continue-on-error",
    takes: "switch",
    doc: "Colcon goes on with the other packages when one fails",
  },
  {
    label: "$(run-all) --executor",
    description: "parallel, the default of colcon, or sequential",
    flag: "executor",
    takes: "executor",
    doc: "How colcon builds the packages",
  },
  {
    label: "$(layers) --parallel-workers",
    description: "the most packages at once, 0 for no limit",
    flag: "parallel-workers",
    takes: "workers",
    doc: "The most packages built at once, 0 for no limit",
  },
  {
    label: "$(tools) --cmake-args",
    description: "the arguments of CMake, in one line",
    flag: "cmake-args",
    takes: "line",
    doc: "The arguments of CMake, in one line",
  },
  {
    label: "$(target) --cmake-target",
    description: "this target instead of the default one",
    flag: "cmake-target",
    takes: "line",
    doc: "The target built in place of the default one",
  },
];

/** What is written into the defaults, or taken out of them. */
interface Value extends vscode.QuickPickItem {
  value: string;
}

export class BuildDefaults {
  constructor(private readonly tools: Tools) {}

  set = async (): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const picked = await vscode.window.showQuickPick(OPTIONS, {
      title: "rbm set build",
      placeHolder: "Which default of colcon build?",
      matchOnDescription: true,
    });
    if (!picked) return;
    const current = await this.current();
    const value = await this.valueOf(picked, current.get(`--${picked.flag}`));
    if (value === undefined) return;
    const args = ["set", "build", `--${picked.flag}`, value];
    // The defaults are where the user's colcon reads them, not in a workspace.
    const outcome: Outcome = await this.tools.runner.run(args, {
      cwd: homedir(),
      title: `rbm set build --${picked.flag} ${value}`,
    });
    await report(
      outcome,
      "set build",
      this.tools.log,
      value === "OFF"
        ? `Took --${picked.flag} out of the defaults of colcon build`
        : `Wrote --${picked.flag} ${value} into the defaults of colcon build`,
    );
  };

  /** What the defaults say now, by option; nothing where they say nothing, or could not be read. */
  private async current(): Promise<Map<string, string | null>> {
    const outcome = await this.tools.runner.ask(["set", "build"], homedir());
    const said = new Map<string, string | null>();
    if (!ok(outcome)) return said;
    for (const line of outcome.out.split("\n")) {
      const match = /^\s+(--[\w-]+): (.*)$/.exec(line);
      if (match) said.set(match[1], match[2]);
    }
    return said;
  }

  /** The value the option is set to, picked or typed; `OFF` takes it out. Undefined when the question was left. */
  private valueOf(
    option: Option,
    now: string | null | undefined,
  ): Thenable<string | undefined> {
    const title = `rbm set build: --${option.flag}`;
    // What is written now is said of the value that keeps it so.
    const said = (description: string, when: boolean): string =>
      when ? `${description}, as it is` : description;
    const off = now === null || now === undefined;
    const pick = (
      items: Value[],
      placeHolder: string,
    ): Thenable<string | undefined> =>
      vscode.window
        .showQuickPick(items, { title, placeHolder, matchOnDetail: true })
        .then((picked) => picked?.value);
    const ask = (
      prompt: string,
      validate: (text: string) => string | undefined,
    ): Thenable<string | undefined> =>
      vscode.window
        .showInputBox({
          title,
          prompt,
          value: now ?? "",
          ignoreFocusOut: true,
          validateInput: validate,
        })
        .then((typed) =>
          typed === undefined
            ? undefined
            : typed.trim() === ""
              ? "OFF"
              : typed.trim(),
        );
    switch (option.takes) {
      case "switch":
        return pick(
          [
            {
              label: "on",
              description: said(
                "write the option into the defaults",
                now === "true",
              ),
              value: "on",
            },
            {
              label: "off",
              description: said("take the option out of them", off),
              value: "OFF",
            },
          ],
          "On or off?",
        );
      case "executor":
        return pick(
          [
            {
              label: "parallel",
              description: said(
                "the default of colcon: every package that can be built at once",
                now === "parallel",
              ),
              value: "parallel",
            },
            {
              label: "sequential",
              description: said("one package at a time", now === "sequential"),
              value: "sequential",
            },
            {
              label: "off",
              description: said("take the option out of them", off),
              value: "OFF",
            },
          ],
          "How does colcon build?",
        );
      case "workers":
        return ask(
          `${option.doc}; empty takes the option out of the defaults`,
          (text) =>
            text.trim() === "" || /^\d+$/.test(text.trim())
              ? undefined
              : "A whole number, or nothing",
        );
      case "line":
        return ask(
          `${option.doc}; empty takes the option out of the defaults`,
          () => undefined,
        );
    }
  }
}
