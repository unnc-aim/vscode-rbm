/**
 * What an rbm.toml may say: its tables, the setting each one takes, and what
 * the settings mean. The words are those of `rbm`, which refuses a file by them.
 */

export type Type =
  | "string"
  | "path"
  /** A string, an integer or a boolean: what a variable or a setting of a unit may be. */
  | "variable"
  | "boolean"
  | "policy"
  | "restart"
  | "list"
  | "map"
  /** A list of tables, each one a service. */
  | "services";

export interface Setting {
  name: string;
  type: Type;
  /** What it means, as Markdown. */
  doc: string;
  /** What it is when it is left out. */
  fallback?: string;
  /** What a completion puts in, when that is not the name alone. */
  snippet?: string;
  /** The name of the struct the reader of rbm refuses by, when it is not a plain map. */
  struct?: string;
}

export const UNIT_DIR = "/etc/systemd/system";
export const WANTED_BY = "multi-user.target";
export const RESTART = "on-failure";
export const RESTART_SEC = "3";

/** `Restart=` as systemd takes it. */
export const RESTARTS = ["always", "on-failure", "on-abort", "no"];
/** Whether a service takes part in the commands that name no service. */
export const POLICIES = ["auto", "manual"];
/** What brings the services up at boot, as systemd names it. */
export const TARGETS = ["multi-user.target", "graphical.target"];
/** Shells rbm runs a command with. */
export const SHELLS = ["/bin/bash", "/usr/bin/zsh", "/usr/bin/fish"];

/** The kind of value a setting takes, in a word. */
function typeSays(type: Type): string {
  switch (type) {
    case "string":
      return "string";
    case "path":
      return "path";
    case "variable":
      return "string | integer | boolean";
    case "boolean":
      return "boolean";
    case "policy":
      return '"auto" | "manual"';
    case "restart":
      return "string";
    case "list":
      return "array";
    case "map":
      return "table";
    case "services":
      return "array of tables";
  }
}

/** How a setting is shown in a list of completions. */
export function detailOf(setting: Setting): string {
  return setting.fallback
    ? `${typeSays(setting.type)}, default ${setting.fallback}`
    : typeSays(setting.type);
}

export const ROOT: Setting[] = [
  {
    name: "submodules",
    type: "list",
    doc: "Directories below this one that have an `rbm.toml` of their own, at any depth. A command run here covers their services too.",
    snippet: "submodules = [$1]$0",
  },
  {
    name: "systemd",
    type: "map",
    struct: "Systemd",
    doc: "Where the unit files go, and what brings them up at boot.",
    snippet:
      '\n\n[systemd]$0\nunit_dir = "${1:/etc/systemd/system}"\nwanted_by = "${2:multi-user.target}"',
  },
  {
    name: "default",
    type: "map",
    struct: "Defaults",
    doc: "What every service takes unless one of them says otherwise: the account, the restart policy, the source scripts and the variables.",
    snippet:
      '\n\n[default]$0\nrestart = "${1:on-failure}"\nrestart_sec = ${2:3}\nsource_scripts = [$3]',
  },
  {
    name: "services",
    type: "services",
    doc: "The services of the file, a `[[services]]` table each.",
    snippet: '\n\n[[services]]$0\nname = "$1"\ncommand = "$2"',
  },
];

export const SYSTEMD: Setting[] = [
  {
    name: "unit_dir",
    type: "path",
    doc: "Where the unit files are written.",
    fallback: `\`${UNIT_DIR}\``,
  },
  {
    name: "wanted_by",
    type: "string",
    doc: "The target that brings the services up at boot.",
    fallback: `\`${WANTED_BY}\``,
  },
];

export const DEFAULTS: Setting[] = [
  {
    name: "user",
    type: "string",
    doc: "The user the services run as.",
    fallback: "whoever deploys the file",
  },
  {
    name: "group",
    type: "string",
    doc: "The group the services run in.",
    fallback: "the group of `user`",
  },
  {
    name: "home",
    type: "path",
    doc: "The home directory of the services.",
    fallback: "the home of `user`",
  },
  {
    name: "shell",
    type: "path",
    doc: "The shell that sources the scripts and runs the command. It takes the dialect of its line from it.",
    fallback:
      "the login shell of `user` when it is Bash, Zsh, a POSIX shell or Fish, and `/bin/bash` when it is not",
  },
  {
    name: "restart",
    type: "restart",
    doc: "`Restart=` of the units: whether systemd starts a service again when it ends.",
    fallback: `\`${RESTART}\``,
  },
  {
    name: "restart_sec",
    type: "variable",
    doc: "`RestartSec=` of the units: how long systemd waits before it starts a service again.",
    fallback: `\`${RESTART_SEC}\``,
  },
  {
    name: "source_scripts",
    type: "list",
    doc: "Scripts a shell sources before it runs a command, in order; a relative path starts at this directory.",
  },
  {
    name: "environment",
    type: "map",
    doc: 'Variables for every service, a string, an integer or a boolean each. `environment = { KEY = "value" }` on one line, or `environment.KEY = "value"` on lines of their own, reads the same.',
    snippet: "environment.${1:NAME} = ${2:value}",
  },
];

const of_DEFAULTS: Record<string, Setting> = Object.fromEntries(
  DEFAULTS.map((s) => [s.name, s]),
);

export const SERVICE: Setting[] = [
  {
    name: "name",
    type: "string",
    doc: "The systemd unit, `name.service`, and the name the service is called by: letters, digits, `.`, `_`, `@` and `-`, starting with a letter or a digit.",
  },
  {
    name: "command",
    type: "string",
    doc: "What runs, as it would be typed in a terminal: `ros2 launch …` or `ros2 run …`. It must not be empty.",
  },
  {
    name: "description",
    type: "string",
    doc: "What the service does, as systemd shows it. One line.",
  },
  {
    name: "requires",
    type: "list",
    doc: "Services of this file that must be up first.",
  },
  {
    name: "options",
    type: "map",
    doc: "Settings of the `[Service]` section of the unit, as systemd takes them, a line each: `options.Nice = -10`.",
    snippet: "options.${1:Nice} = ${2:-10}",
  },
  {
    ...of_DEFAULTS.user,
    doc: 'The user this service runs as, in place of `user` in `[default]`; `"root"` to run it as root.',
  },
  {
    ...of_DEFAULTS.group,
    doc: "The group this service runs in, in place of `group` in `[default]`.",
  },
  {
    ...of_DEFAULTS.home,
    doc: "The home directory of this service, in place of `home` in `[default]`.",
  },
  {
    ...of_DEFAULTS.source_scripts,
    doc: "In place of `source_scripts` in `[default]`; an empty list sources nothing.",
  },
  {
    ...of_DEFAULTS.environment,
    doc: 'Variables on top of those in `[default]`, or in place of their values: `environment = { KEY = "value" }` on one line, or `environment.KEY = "value"` on lines of their own.',
  },
  {
    ...of_DEFAULTS.restart,
    doc: "`Restart=` of this unit, in place of `restart` in `[default]`.",
  },
  {
    ...of_DEFAULTS.restart_sec,
    doc: "`RestartSec=` of this unit, in place of `restart_sec` in `[default]`.",
  },
  {
    name: "start",
    type: "policy",
    doc: "`manual`: started only when named, and not on boot.",
    fallback: "`auto`",
  },
  {
    name: "stop",
    type: "policy",
    doc: "`manual`: stopped, disabled or removed only when named, and left running by `apply` and `update` unless its unit file changed.",
    fallback: "`auto`",
  },
  {
    name: "enable",
    type: "boolean",
    doc: "Start on boot.",
    fallback: "`true`",
  },
];

/** What stands under a path: the settings of a table, the variables of an environment, the settings of a unit, or nothing. */
export type Fields =
  | { kind: "struct"; settings: Setting[] }
  | { kind: "variables" }
  | { kind: "unit" }
  | { kind: "none" };

/** What the path holds, from the top of the file: `[default]` by its header, or by `default.environment`. */
export function fieldsAt(path: string[]): Fields {
  const [first, second] = path;
  if (path.length === 0) return { kind: "struct", settings: ROOT };
  if (path.length === 1) {
    if (first === "systemd") return { kind: "struct", settings: SYSTEMD };
    if (first === "default") return { kind: "struct", settings: DEFAULTS };
    if (first === "services") return { kind: "struct", settings: SERVICE };
    return { kind: "none" };
  }
  // A service is written under `[services.environment]` too: TOML reads the table as the last service's.
  if (
    path.length === 2 &&
    (first === "default" || first === "services") &&
    second === "environment"
  )
    return { kind: "variables" };
  if (path.length === 2 && first === "services" && second === "options")
    return { kind: "unit" };
  return { kind: "none" };
}

/** Settings of the `[Service]` section of a unit that robots often set, for `options.` */
export const UNIT_SETTINGS = [
  "AmbientCapabilities",
  "CPUAffinity",
  "CPUSchedulingPolicy",
  "CPUSchedulingPriority",
  "CapabilityBoundingSet",
  "EnvironmentFile",
  "IOSchedulingClass",
  "LimitCORE",
  "LimitMEMLOCK",
  "LimitRTPRIO",
  "LimitRTTIME",
  "MemoryMax",
  "MemoryDenyWriteExecute",
  "Nice",
  "OOMScoreAdjust",
  "Restart",
  "RestartSec",
  "RuntimeMaxSec",
  "RealtimePriority",
  "SupplementaryGroups",
  "TimeoutStopSec",
  "Type",
  "WatchdogSec",
];

/** Whether `name` can be the name of a unit: letters, digits, `.`, `_`, `@` and `-`, not starting with a symbol. */
export function isUnitName(name: string): boolean {
  return (
    name.length > 0 &&
    /[A-Za-z0-9]/.test(name[0]) &&
    [...name].every((c) => /[A-Za-z0-9_.@-]/.test(c))
  );
}

/** The extension of a file name as Rust reads it: nothing for a name that starts or ends with a dot alone. */
export function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : null;
}

/** The unit file of a service: its name with the suffix when it has none. */
export function unitFileName(name: string): string {
  return name.endsWith(".service") ? name : `${name}.service`;
}

/** Whether `key` can name a variable: letters, digits and `_`, starting with a letter or `_`. */
export function isVariableName(key: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(key);
}

/** Whether `key` can name a setting of a unit, as systemd names them: letters and digits, starting with a letter. */
export function isSettingName(key: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]*$/.test(key);
}

/** Whether `path` is a directory below the file: a name under it, with no `..` on the way. A leading `./` is harmless. */
export function isBelow(path: string): boolean {
  if (path.startsWith("/")) return false;
  const parts = path.split("/").filter((part) => part !== "" && part !== ".");
  return parts.length > 0 && parts.every((part) => part !== "..");
}
