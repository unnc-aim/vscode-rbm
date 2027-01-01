/**
 * What `rbm set colcon` and `rbm set catkin` write: the options of each, how
 * each takes its value, and what the two say is set, read as it would be typed
 * to set it. The asking and the running are in `commands/defaults.ts`.
 */

/** Which build tool's defaults are set. */
export type Tool = "colcon" | "catkin";

/** How an option takes its value. */
export type Takes =
  /** On or off; the flag alone is on. */
  | "switch"
  /** One of a few words, or off. */
  | "oneof"
  /** A whole number, or off. */
  | "number"
  /** Event handlers, one a word, each with `+` or `-` at its end; `off` alone. */
  | "handlers"
  /** A line of arguments, as a shell would split it; off. */
  | "line"
  /** Packages, one a word; `off` alone. */
  | "packages"
  /** One word, or off. */
  | "word"
  /** `--option`: a name, then what it takes, or off to take it out. */
  | "pair";

export interface Option {
  /** The flag as it goes on the command line, with its dashes; of another option, `--option` and its name. */
  flag: string;
  takes: Takes;
  /** The words a `oneof` takes, without `off`, and what each of them means. */
  words?: readonly string[];
  told?: readonly string[];
  /** The question a list asks; `On or off?` where a switch is picked. */
  ask?: string;
  /** What the list shows: a codicon and the flag. */
  label: string;
  /** What it does, for the list. */
  description: string;
  /** What it means, for the box its value is typed into. */
  doc: string;
}

const COLCON: readonly Option[] = [
  {
    flag: "--symlink-install",
    takes: "switch",
    label: "$(link) --symlink-install",
    description: "link the sources instead of copying them",
    doc: "Colcon links the sources instead of copying them",
  },
  {
    flag: "--merge-install",
    takes: "switch",
    label: "$(split-horizontal) --merge-install",
    description: "one install prefix for every package",
    doc: "Colcon uses one install prefix for every package",
  },
  {
    flag: "--continue-on-error",
    takes: "switch",
    label: "$(debug-continue) --continue-on-error",
    description: "go on with the other packages when one fails",
    doc: "Colcon goes on with the other packages when one fails",
  },
  {
    flag: "--executor",
    takes: "oneof",
    words: ["parallel", "sequential"],
    told: [
      "the default of colcon: every package that can be built at once",
      "one package at a time",
    ],
    ask: "How does colcon build?",
    label: "$(run-all) --executor",
    description: "parallel, the default of colcon, or sequential",
    doc: "How colcon builds the packages",
  },
  {
    flag: "--parallel-workers",
    takes: "number",
    label: "$(layers) --parallel-workers",
    description: "the most packages at once, 0 for no limit",
    doc: "The most packages built at once, 0 for no limit",
  },
  {
    flag: "--event-handlers",
    takes: "handlers",
    label: "$(output) --event-handlers",
    description:
      "what colcon prints during a build, each handler with + or - at its end",
    doc: "The event handlers of colcon, each with + or - at its end",
  },
  {
    flag: "--cmake-args",
    takes: "line",
    label: "$(tools) --cmake-args",
    description: "the arguments of CMake, in one line",
    doc: "The arguments of CMake, in one line",
  },
  {
    flag: "--cmake-target",
    takes: "word",
    label: "$(target) --cmake-target",
    description: "this target instead of the default one",
    doc: "The target built in place of the default one",
  },
];

const CATKIN: readonly Option[] = [
  {
    flag: "--install",
    takes: "switch",
    label: "$(package) --install",
    description:
      "install each package after building it, as a catkin_make workspace does",
    doc: "Catkin installs each package after building it",
  },
  {
    flag: "--isolate-install",
    takes: "switch",
    label: "$(split-horizontal) --isolate-install",
    description:
      "an install space of its own for each package, as catkin_make_isolated does",
    doc: "Catkin gives each package an install space of its own",
  },
  {
    flag: "--jobs",
    takes: "number",
    label: "$(layers) --jobs",
    description: "the packages to build at once, 0 for no limit",
    doc: "The packages catkin builds at once, 0 for no limit",
  },
  {
    flag: "--buildlist",
    takes: "packages",
    label: "$(checklist) --buildlist",
    description: "only these packages, as many as named",
    doc: "The only packages catkin builds, one a word",
  },
  {
    flag: "--skiplist",
    takes: "packages",
    label: "$(exclude) --skiplist",
    description: "these packages left out, as many as named",
    doc: "The packages catkin leaves out, one a word",
  },
  {
    flag: "--cmake-args",
    takes: "line",
    label: "$(tools) --cmake-args",
    description: "the arguments of CMake, in one line",
    doc: "The arguments of CMake, in one line",
  },
  {
    flag: "--make-args",
    takes: "line",
    label: "$(tools) --make-args",
    description: "the arguments of make, in one line",
    doc: "The arguments of make, in one line",
  },
  {
    flag: "--catkin-make-args",
    takes: "line",
    label: "$(wrench) --catkin-make-args",
    description: "the arguments of catkin_make, in one line",
    doc: "The arguments of catkin_make, in one line",
  },
];

/** `--option`: any other option, by the name it has in the file; the name is asked for first. */
const OTHER: Record<Tool, Option> = {
  colcon: {
    flag: "--option",
    takes: "pair",
    label: "$(add) --option NAME VALUE",
    description:
      "any other option of colcon build, by its name in the file of defaults",
    doc: "The value, in the shape colcon reads for it",
  },
  catkin: {
    flag: "--option",
    takes: "pair",
    label: "$(add) --option KEY VALUE",
    description: "any other key of the configuration, by its name in the file",
    doc: "The value, in the shape catkin reads for it",
  },
};

const WITH_A_FLAG: Record<Tool, readonly Option[]> = {
  colcon: COLCON,
  catkin: CATKIN,
};

/** The options to offer, in the order of rbm: those with a flag, then every other one the file has set, then `--option` for one more. */
export function offered(
  tool: Tool,
  now: ReadonlyMap<string, string>,
): Option[] {
  const set = [...now.keys()]
    .filter((flag) => flag.startsWith(`${OTHER[tool].flag} `))
    .map((flag): Option => {
      const other = OTHER[tool];
      return {
        ...other,
        flag,
        label: `$(tools) ${flag}`,
        description: now.get(flag) ?? "",
      };
    });
  return [...WITH_A_FLAG[tool], ...set, OTHER[tool]];
}

/** What `rbm set colcon` or `rbm set catkin` says without a flag, by option: the rest of its line as it would be typed to set it; a switch that stands alone, nothing; another option by `--option` and its name. */
export function setNow(said: string): Map<string, string> {
  const now = new Map<string, string>();
  for (const line of said.split("\n")) {
    const match = /^ {2}(--\S+)(?: (.*))?$/.exec(line);
    if (!match) continue;
    const other = /^(\S+) (.*)$/.exec(match[2] ?? "");
    now.set(
      match[1] === "--option" && other ? `--option ${other[1]}` : match[1],
      match[1] === "--option" && other ? other[2] : (match[2] ?? ""),
    );
  }
  return now;
}

/** What goes to rbm after `set <tool>` for an option and what was typed for it: nothing typed, or `off`, takes the option out. */
export function argvOf(option: Option, typed: string, name = ""): string[] {
  const value = typed.trim();
  const off = value === "" || value.toLowerCase() === "off";
  switch (option.takes) {
    case "switch":
      return [option.flag, value];
    case "oneof":
      return [option.flag, value];
    case "number":
    case "word":
    case "line":
      return [option.flag, off ? "off" : value];
    case "handlers":
    case "packages":
      return off ? [option.flag, "off"] : [option.flag, ...value.split(/\s+/)];
    case "pair":
      return [
        "--option",
        name || option.flag.slice("--option ".length),
        off ? "off" : value,
      ];
  }
}

/** What is the matter with what was typed for an option, for the box it is typed into; undefined where it will do. */
export function refusalOf(option: Option, typed: string): string | undefined {
  const value = typed.trim();
  const off = value === "" || value.toLowerCase() === "off";
  switch (option.takes) {
    case "number":
      return off || /^\d+$/.test(value)
        ? undefined
        : "A whole number, or nothing";
    case "word":
      return off || !/\s/.test(value) ? undefined : "One word, or nothing";
    case "handlers":
      return off || value.split(/\s+/).every((word) => /^\w+[+-]$/.test(word))
        ? undefined
        : "Handlers of colcon with + or - at their end, a space between them; nothing takes the option out";
    // Another option takes what the tool reads for it: rbm says where it does not.
    default:
      return undefined;
  }
}

/** Whether a name typed for `--option` is one: as a key of the file, letters, digits, dashes and underscores, a word at the start. */
export function isAName(name: string): boolean {
  return /^[A-Za-z0-9][\w-]*$/.test(name);
}

/** What was written or taken out, as it would be typed: a switch stands alone, and an option taken out is named without `off`. */
export function typedOf(option: Option, argv: readonly string[]): string {
  const words =
    argv.at(-1) === "off"
      ? argv.slice(0, -1)
      : option.takes === "switch" && argv[1] === "on"
        ? argv.slice(0, 1)
        : argv;
  return words.join(" ");
}
