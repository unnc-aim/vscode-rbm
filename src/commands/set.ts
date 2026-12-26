/**
 * `rbm set ros2` from a list: the ROS variables, each written into the startup files of the user's shell.
 */

import * as vscode from "vscode";
import { homedir } from "node:os";
import type { Outcome } from "../cli/run.ts";
import { report, ready } from "./common.ts";
import type { Tools } from "./tools.ts";

/** The largest number ROS takes for a domain. */
const LARGEST_DOMAIN = 232;

interface Choice extends vscode.QuickPickItem {
  /** The option of `rbm set ros2`, and what it sets. */
  flag: "--domain-id" | "--rmw" | "--localhost-only";
}

const CHOICES: Choice[] = [
  {
    label: "$(globe) ROS_DOMAIN_ID",
    description: "which network the nodes talk on",
    flag: "--domain-id",
  },
  {
    label: "$(broadcast) RMW_IMPLEMENTATION",
    description: "the middleware the nodes talk through",
    flag: "--rmw",
  },
  {
    label: "$(home) ROS_LOCALHOST_ONLY",
    description: "this machine alone",
    flag: "--localhost-only",
  },
];

export class Settings {
  constructor(private readonly tools: Tools) {}

  set = async (): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const picked = await vscode.window.showQuickPick(CHOICES, {
      title: "rbm set ros2",
      placeHolder: "Which variable?",
    });
    if (!picked) return;
    const value = await this.valueOf(picked.flag);
    if (value === undefined) return;
    const args = ["set", "ros2", picked.flag, value, "--force"];
    // The variable is written where the shell of the user reads, not in a workspace.
    const outcome: Outcome = await this.tools.runner.run(args, {
      cwd: homedir(),
      title: `rbm set ros2 ${picked.flag} ${value}`,
    });
    await report(
      outcome,
      "set",
      this.tools.log,
      `Wrote ${picked.label.replace(/^\$\([^)]*\) /, "")} = ${value} into the startup files of the shell`,
    );
  };

  /** The value the variable is set to, typed or picked. */
  private valueOf(flag: Choice["flag"]): Thenable<string | undefined> {
    const ask = (
      prompt: string,
      validate: (text: string) => string | undefined,
    ): Thenable<string | undefined> =>
      vscode.window.showInputBox({
        title: "rbm set ros2",
        prompt,
        validateInput: validate,
        ignoreFocusOut: true,
      });
    if (flag === "--domain-id") {
      return ask(
        "ROS_DOMAIN_ID: the number of the domain, as ROS takes it",
        (text) =>
          /^\d+$/.test(text) && Number(text) <= LARGEST_DOMAIN
            ? undefined
            : `A number from 0 to ${LARGEST_DOMAIN}`,
      );
    }
    if (flag === "--rmw") {
      return ask(
        "RMW_IMPLEMENTATION: the middleware, as ROS names it",
        (text) => (text === "" ? "A name is needed" : undefined),
      );
    }
    return vscode.window
      .showQuickPick(
        [
          { label: "0", description: "every network interface" },
          { label: "1", description: "this machine alone" },
        ],
        {
          title: "rbm set ros2: ROS_LOCALHOST_ONLY",
          placeHolder: "Talk to this machine alone?",
        },
      )
      .then((picked) => picked?.label);
  }
}
