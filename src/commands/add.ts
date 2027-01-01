/**
 * Adding a service as a wizard of VS Code, on what `rbm add --list` offers:
 * the package, how to run it, its questions answered or not, then `rbm add`
 * writes the file with everything that was given.
 */

import * as vscode from "vscode";
import { type Outcome, refusal } from "../cli/run.ts";
import {
  type Argument,
  type Listing,
  type Package,
  readListing,
  type Way,
} from "../rbm/json.ts";
import { isUnitName } from "../rbm/schema.ts";
import { report, ready, saved } from "./common.ts";
import type { Targets } from "./common.ts";
import type { Tools } from "./tools.ts";

/** How long `rbm add --list` may take: it reads every launch file of the workspace. */
const PATIENCE = 60_000;

const ANSWER: vscode.QuickPickItem = {
  label: "$(edit) Answer its questions",
  description: "a value for each argument",
};
const DEFAULTS: vscode.QuickPickItem = {
  label: "$(check) Take the defaults",
  description: "only an argument without a default is asked for",
};

/** A service as the wizard worked it out: what `rbm add` is given, and its name. */
interface Addition {
  args: string[];
  name: string;
}

interface PackageItem extends vscode.QuickPickItem {
  pack: Package;
}

/** To ask for the packages from outside the workspace instead. */
const OUTSIDE: PackageItem = {
  label: "$(search) Packages from outside the workspace…",
  description: "installed by ROS, or by another workspace",
  pack: { name: "", external: true, ways: [] },
};

function wayLabel(way: Way): string {
  return way.how === "run"
    ? `$(terminal) Run ${way.target}`
    : `$(rocket) Launch ${way.target}`;
}

export class AddWizard {
  constructor(
    private readonly tools: Tools,
    private readonly targets: Targets,
  ) {}

  async add(...args: unknown[]): Promise<void> {
    if (!ready(this.tools.binary)) return;
    const directory = await this.targets.workspace(args);
    if (!directory) return;
    await saved(directory);
    // The packages of the workspace come first; those from outside when asked for.
    let outside = false;
    let pack: Package;
    for (;;) {
      const listing = await this.list(directory, outside);
      if (!listing) return;
      // A workspace that is not built has no install directory to find its packages in.
      if (!listing.built) {
        if (await this.build(directory, listing.workspace)) continue;
        return;
      }
      const picked = await this.pickPackage(listing, !outside);
      if (!picked) return;
      if (picked === OUTSIDE) {
        outside = true;
        continue;
      }
      pack = picked.pack;
      break;
    }
    const ways = await this.pickWays(pack);
    if (!ways) return;
    for (const way of ways) {
      const addition = await this.describe(pack, way);
      if (addition) await this.write(directory, addition);
    }
  }

  /** Builds the workspace with colcon when that is chosen; true when it was built, to look for its packages again. */
  private async build(directory: string, workspace: string): Promise<boolean> {
    const choice = await vscode.window.showWarningMessage(
      `${workspace} is not built: its packages are found in what colcon installs. Build it now?`,
      "Build with colcon",
    );
    if (!choice) return false;
    // A build is the user's own: it needs no root, and gets no password.
    const outcome: Outcome = await this.tools.runner.run(["build"], {
      cwd: directory,
      title: `rbm build in ${workspace}`,
    });
    await report(outcome, "build", this.tools.log, "Built the workspace");
    return outcome.code === 0;
  }

  /** What the workspace has to run, or null where rbm could not say. */
  private async list(
    directory: string,
    outside: boolean,
  ): Promise<Listing | null> {
    const outcome = await this.tools.runner.ask(
      ["add", "--list", ...(outside ? ["--external"] : [])],
      directory,
      PATIENCE,
    );
    try {
      return readListing(outcome.out);
    } catch (error) {
      // The listing is read quietly; what went wrong is kept for the Output to show.
      for (const line of refusal(outcome).split("\n"))
        this.tools.log.warn(line);
      void vscode.window
        .showErrorMessage(
          `rbm add --list did not do: ${(error as Error).message}`,
          "Show Output",
        )
        .then((choice) => {
          if (choice) this.tools.log.show();
        });
      return null;
    }
  }

  /** The package to add, or `OUTSIDE` to be offered those from outside the workspace. */
  private async pickPackage(
    listing: Listing,
    canGoOutside: boolean,
  ): Promise<PackageItem | undefined> {
    if (listing.missing.length > 0) {
      void vscode.window.showWarningMessage(
        `Source scripts that are not on this machine: ${listing.missing.join(", ")}`,
      );
    }
    const items: PackageItem[] = listing.packages.map((pack) => ({
      label: pack.name,
      description: [
        `${pack.ways.length} way${pack.ways.length === 1 ? "" : "s"}`,
        pack.external ? "outside the workspace" : "",
      ]
        .filter((word) => word !== "")
        .join(" · "),
      detail: pack.ways.map((way) => way.command).join("\n"),
      pack,
    }));
    if (canGoOutside) items.push(OUTSIDE);
    if (items.length === 0) {
      void vscode.window.showInformationMessage(
        `No package of ${listing.workspace} has a launch file or an executable. Build the workspace with colcon first.`,
      );
      return undefined;
    }
    return vscode.window.showQuickPick(items, {
      title: "Add a Service: package",
      placeHolder: "Which package?",
      matchOnDescription: true,
      matchOnDetail: true,
    });
  }

  /** How to run the package: the ways ticked, the first one by default; one service for each. */
  private async pickWays(pack: Package): Promise<Way[] | undefined> {
    interface WayItem extends vscode.QuickPickItem {
      way: Way;
    }
    const picked = await vscode.window.showQuickPick(
      pack.ways.map((way, index): WayItem => ({
        label: wayLabel(way),
        description: [way.name, way.inFile ? "in the file already" : ""]
          .filter((word) => word !== "")
          .join(" · "),
        detail: [way.command, way.error ?? ""]
          .filter((word) => word !== "")
          .join("\n"),
        picked: index === 0 && way.error === null,
        way,
      })),
      {
        title: `Add a Service: ${pack.name}`,
        placeHolder: "Tick how to run it; one service for each",
        matchOnDetail: true,
        canPickMany: true,
      },
    );
    return picked?.length ? picked.map((one) => one.way) : undefined;
  }

  /** The questions of the wizard for one way: its arguments, its name and its description. Null when one of them is left unanswered. */
  private async describe(pack: Package, way: Way): Promise<Addition | null> {
    const answers = await this.answers(way);
    if (answers === null) return null;
    const name = await vscode.window.showInputBox({
      title: `Add a Service: ${way.target}`,
      prompt: way.inFile
        ? "A service of this name is in the file already: another name, or the same to replace it"
        : "The name of the service, as `rbm start` takes it",
      value: way.name,
      ignoreFocusOut: true,
      validateInput: (text) =>
        isUnitName(text)
          ? undefined
          : "Letters, digits, `.`, `_`, `@` and `-`, starting with a letter or a digit",
    });
    if (name === undefined) return null;
    const description = await vscode.window.showInputBox({
      title: `Add a Service: ${way.target}`,
      prompt: "What the service does, as systemd shows it",
      value: way.description,
      ignoreFocusOut: true,
    });
    if (description === undefined) return null;
    const args = ["add", pack.name];
    if (pack.external) args.push("--external");
    args.push(way.how === "run" ? "--run" : "--launch", way.target);
    // A node reads its parameters from a file of its package when one is chosen.
    if (way.how === "run" && way.configFiles.length > 0) {
      const file = await this.paramsFile(way);
      if (file === undefined) return null;
      if (file !== "") args.push("--params-file", file);
    }
    for (const [key, value] of answers)
      args.push("--argument", `${key}:=${value}`);
    args.push("--name", name, "--description", description);
    // The name it would have had over one in the file replaces it.
    if (way.inFile && name === way.name) args.push("--replace");
    // Everything is given: rbm asks nothing.
    return { args: [...args, "--yes"], name };
  }

  /** The parameter file a node reads its parameters from, among those of its package; "" for none. Undefined when the question was left. */
  private paramsFile(way: Way): Thenable<string | undefined> {
    return vscode.window
      .showQuickPick(
        [
          {
            label: "$(circle-outline) No parameter file",
            description: "the parameters as the command line gives them",
            file: "",
          },
          ...way.configFiles.map((file) => ({
            label: `$(file-code) ${file}`,
            description: "a parameter file of the package",
            file,
          })),
        ],
        {
          title: `Add a Service: ${way.target}`,
          placeHolder: "A parameter file for the node?",
        },
      )
      .then((picked) => picked?.file);
  }

  /** A value for each argument of the way. Null when the questions are left; under `--yes` rbm refuses a way whose argument without a default has no value. */
  private async answers(way: Way): Promise<Map<string, string> | null> {
    const answers = new Map<string, string>();
    if (way.arguments.length === 0) return answers;
    const choice = await vscode.window.showQuickPick([ANSWER, DEFAULTS], {
      title: `Add a Service: ${way.target}`,
      placeHolder: "Answer its questions, or take the defaults?",
    });
    if (!choice) return null;
    for (const argument of way.arguments) {
      // With the defaults taken, only an argument that has none is asked for.
      if (choice === DEFAULTS && argument.default !== null) continue;
      const value = await this.answer(way, argument);
      if (value === undefined) return null;
      answers.set(argument.name, value);
    }
    return answers;
  }

  private answer(way: Way, argument: Argument): Thenable<string | undefined> {
    const required = argument.default === null;
    const prompt = [
      argument.description,
      `Argument "${argument.name}"${required ? ", which has no default" : ""}`,
    ]
      .filter((word) => word !== "")
      .join("\n");
    return vscode.window.showInputBox({
      title: `Add a Service: ${way.target}`,
      prompt,
      value: argument.default ?? "",
      ignoreFocusOut: true,
      validateInput: (text) =>
        required && text.trim() === ""
          ? "This argument has no default: it needs a value"
          : undefined,
    });
  }

  /** `rbm add` with everything that was chosen. */
  private async write(directory: string, addition: Addition): Promise<void> {
    const outcome: Outcome = await this.tools.runner.run(addition.args, {
      cwd: directory,
      title: `rbm add ${addition.name}`,
    });
    await report(
      outcome,
      "add",
      this.tools.log,
      `Added service ${addition.name}`,
    );
  }
}
