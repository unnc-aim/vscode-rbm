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
  | "services"
  /** A whole number, as the reader takes it: `confirm_sec`, `retries`. */
  | "integer"
  /** Seconds with their unit: `30s`, `5m`, `1m30s`, `2h`. */
  | "duration"
  /** The one command of a `healthcheck`: a list of words, the first naming the command. */
  | "test";

export interface Setting {
  name: string;
  type: Type;
  /** What it means, as Markdown. */
  doc: string;
  /** What it is when it is left out. */
  fallback?: string;
  /** What a completion puts in, when that is not the name alone. */
  snippet?: string;
  /** What the reader says a value should be, when the setting is a table of rbm's own: `struct Systemd`, `a table of a health check`. */
  struct?: string;
  /** Of a whole number: the least and the most it takes, refused in the words of rbm where it is outside. */
  bounds?: { least?: number; most?: number };
  /** What stands in a map that is no table of rbm's: a variable each, or the words of a key of the unit. */
  members?: "variable" | "words";
}

export const UNIT_DIR = "/etc/systemd/system";
export const WANTED_BY = "multi-user.target";
export const RESTART = "on-failure";
export const RESTART_SEC = "3";
export const PLIST_DIR = "/Library/LaunchDaemons";
export const LOG_DIR = "/Library/Logs/rbm";
export const CONFIRM_SEC = "2";
/** The most `confirm_sec` takes. */
export const MOST_CONFIRM_SEC = 600;
export const INTERVAL = "10s";
export const TIMEOUT = "5s";
export const RETRIES = "3";
export const START_PERIOD = "0s";
/** The most a duration is, in seconds. */
export const DAY = 24 * 60 * 60;
/** What a duration looks like, as rbm says it. */
export const TAKES_DURATION = "a duration, as `30s`, `5m`, `1m30s` or `2h`";

/** `Restart=` as systemd takes it. */
export const RESTARTS = ["always", "on-failure", "on-abort", "no"];
/** Whether a service takes part in the commands that name no service. */
export const POLICIES = ["auto", "manual"];
/** What brings the services up at boot, as systemd names it. */
export const TARGETS = ["multi-user.target", "graphical.target"];
/** Shells rbm runs a command with. */
export const SHELLS = ["/bin/bash", "/usr/bin/zsh", "/usr/bin/fish"];

/** Every command of `healthcheck.test`, in the order rbm names them. */
export const COMMANDS = [
  "CMD",
  "CMD-SHELL",
  "LOG",
  "PORT",
  "URL",
  "ROS1-NODE",
  "ROS1-TOPIC",
  "ROS1-SERVICE",
  "ROS2-NODE",
  "ROS2-TOPIC",
  "ROS2-SERVICE",
  "ROS2-ACTION",
] as const;
export type Command = (typeof COMMANDS)[number];

/** The commands a check is written with: every one but `ROS1-ACTION`, which is no command, only refused. */
export const OFFERED: Command[] = [
  "CMD",
  "CMD-SHELL",
  "LOG",
  "PORT",
  "URL",
  "ROS1-NODE",
  "ROS1-TOPIC",
  "ROS1-SERVICE",
  "ROS2-NODE",
  "ROS2-TOPIC",
  "ROS2-SERVICE",
  "ROS2-ACTION",
];

/** What each command of `test` passes on, and what it takes. */
export const SAID_OF: Record<Command, string> = {
  CMD: "A program and its arguments: it passes when the program exits with `0`. It runs after the `source_scripts` of the service, in its user, directory and environment.",
  "CMD-SHELL":
    "One line, read by the shell of the service: it passes when the line exits with `0`. Where several conditions make a service healthy, they are joined here.",
  LOG: "A line of the service's log: it passes once the service wrote a line holding it since it was started.",
  PORT: "A port that answers: a number for this machine, or `HOST:PORT`.",
  URL: "An http address that answers `200` to `399`, as `http://localhost:8080/health`. An https address is left to a `CMD` with curl.",
  "ROS1-NODE":
    "A ROS 1 node of that name is up, asked through the ROS 1 command line tools in the environment of the service.",
  "ROS1-TOPIC":
    "A message of a ROS 1 topic comes, read with `rostopic echo -n1`.",
  "ROS1-SERVICE": "A ROS 1 service of that name is there.",
  "ROS2-NODE":
    "A ROS 2 node of that name is up, asked through the ROS 2 command line tools in the environment of the service.",
  "ROS2-TOPIC":
    "A message of a ROS 2 topic comes, read with `ros2 topic echo -n1`, as `ROS2-TOPIC` with `/joint_states`.",
  "ROS2-SERVICE": "A ROS 2 service of that name is there.",
  "ROS2-ACTION": "A ROS 2 action of that name is there.",
};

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
    case "integer":
      return "integer";
    case "duration":
      return "duration";
    case "test":
      return "array";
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
    struct: "struct Systemd",
    doc: "Where the unit files go, and what brings them up at boot. A file has this section or `[launchd]`, for one manager.",
    snippet:
      '\n\n[systemd]$0\nunit_dir = "${1:/etc/systemd/system}"\nwanted_by = "${2:multi-user.target}"',
  },
  {
    name: "launchd",
    type: "map",
    struct: "struct Launchd",
    doc: "For macOS, where launchd runs the services: where the plists go, and where each service writes its log. A file has this section or `[systemd]`, for one manager.",
    snippet:
      '\n\n[launchd]$0\nplist_dir = "${1:/Library/LaunchDaemons}"\nlog_dir = "${2:/Library/Logs/rbm}"',
  },
  {
    name: "apply",
    type: "map",
    struct: "struct Apply",
    doc: "What `rbm apply` waits for after it starts a service, to see that it stays up and becomes healthy. `rbm apply --wait SEC` sets it for one run.",
    snippet: "\n\n[apply]$0\nconfirm_sec = ${1:2}",
  },
  {
    name: "default",
    type: "map",
    struct: "struct Defaults",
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

export const LAUNCHD: Setting[] = [
  {
    name: "plist_dir",
    type: "path",
    doc: "Where the plists of the services are written, as `<name>.plist`.",
    fallback: `\`${PLIST_DIR}\``,
  },
  {
    name: "log_dir",
    type: "path",
    doc: "Where each service writes its log under launchd, as `<name>.log`; launchd has no journal.",
    fallback: `\`${LOG_DIR}\``,
  },
];

export const APPLY: Setting[] = [
  {
    name: "confirm_sec",
    type: "integer",
    bounds: { least: 0, most: MOST_CONFIRM_SEC },
    doc: "How long `rbm apply` waits before a service it started counts as up; `0` waits for nothing. A service that is active then stayed up, and one that is not is said with how it ended.",
    fallback: `\`${CONFIRM_SEC}\``,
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
    name: "unit",
    type: "map",
    members: "words",
    doc: 'Keys of the `[Unit]` section of the unit, as systemd names them, a line each after those of rbm: `unit.After = "docker.service"`, or an array of names, one line each. The names of `After` and `Wants` join the lines rbm writes; `Description` and `Requires` are written by rbm itself.',
    snippet: 'unit.${1:After} = ${2:"docker.service"}',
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
    doc: "`manual`: stopped, disabled or removed only when named, and left running by `apply` unless its unit file changed.",
    fallback: "`auto`",
  },
  {
    name: "enable",
    type: "boolean",
    doc: "Start on boot.",
    fallback: "`true`",
  },
  {
    name: "healthcheck",
    type: "map",
    struct: "a table of a health check",
    doc: 'What makes the service healthy: `rbm status` and `rbm doctor` say whether it is, and `rbm apply` waits for it. Written as dotted keys, `healthcheck.test = ["PORT", 8765]`, as one inline table, or as a `[services.healthcheck]` table. Without it nothing is said of the health of a service.',
    snippet: 'healthcheck.test = ["${1:PORT}", ${2:8765}]',
  },
];

/** The keys of a `healthcheck`. */
export const HEALTH: Setting[] = [
  {
    name: "test",
    type: "test",
    doc: "The one command of the check: its word in capitals, then what it takes. `CMD` a program and its arguments, `CMD-SHELL` a line the shell of the service reads, `LOG` a line of its log, `PORT` a number or `HOST:PORT`, `URL` an http address, and `ROS1-` or `ROS2-` with `NODE`, `TOPIC`, `SERVICE` or `ACTION` a name. Where several make a service healthy, one `CMD-SHELL` line joins them.",
    snippet: 'healthcheck.test = ["${1:PORT}", ${2:8765}]',
  },
  {
    name: "interval",
    type: "duration",
    bounds: { least: 1 },
    doc: "How often the check runs.",
    fallback: `\`${INTERVAL}\``,
  },
  {
    name: "timeout",
    type: "duration",
    bounds: { least: 1 },
    doc: "How long one run of the check may take.",
    fallback: `\`${TIMEOUT}\``,
  },
  {
    name: "retries",
    type: "integer",
    bounds: { least: 1 },
    doc: "Runs failed in a row before the service is unhealthy.",
    fallback: `\`${RETRIES}\``,
  },
  {
    name: "start_period",
    type: "duration",
    doc: "A failed run this long after a start does not count.",
    fallback: `\`${START_PERIOD}\``,
  },
];

/** What stands under a path: the settings of a table, the variables of an environment, the settings of a unit, the keys of its `[Unit]` section, or nothing. */
export type Fields =
  | { kind: "struct"; settings: Setting[] }
  | { kind: "variables" }
  | { kind: "unit" }
  | { kind: "unit-keys" }
  | { kind: "none" };

/** What the path holds, from the top of the file: `[default]` by its header, or by `default.environment`. */
export function fieldsAt(path: string[]): Fields {
  const [first, second] = path;
  if (path.length === 0) return { kind: "struct", settings: ROOT };
  if (path.length === 1) {
    if (first === "systemd") return { kind: "struct", settings: SYSTEMD };
    if (first === "launchd") return { kind: "struct", settings: LAUNCHD };
    if (first === "apply") return { kind: "struct", settings: APPLY };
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
  if (path.length === 2 && first === "services" && second === "unit")
    return { kind: "unit-keys" };
  if (path.length === 2 && first === "services" && second === "healthcheck")
    return { kind: "struct", settings: HEALTH };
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

/** Keys of the `[Unit]` section that robots often set, for `unit.`; `Description` and `Requires` are left out, as rbm writes them. */
export const UNIT_KEYS = [
  "After",
  "AssertPathExists",
  "Before",
  "BindsTo",
  "ConditionPathExists",
  "ConditionPathExistsGlob",
  "Conflicts",
  "Documentation",
  "OnFailure",
  "PartOf",
  "StartLimitIntervalSec",
  "Wants",
];

/** The keys of `[Unit]` rbm writes itself, and what says them instead. */
export const OWN_KEYS: Record<string, string> = {
  Description: "`description` of the service is written as `Description=`",
  Requires:
    "`requires` of the service is written as `Requires=`, and its names land in `After=`",
};

/** Whether `name` can be the name of a unit: letters, digits, `.`, `_`, `@` and `-`, not starting with a symbol. */
export function isUnitName(name: string): boolean {
  return (
    name.length > 0 &&
    /[A-Za-z0-9]/.test(name[0]) &&
    [...name].every((c) => /[A-Za-z0-9_.@-]/.test(c))
  );
}

/** Whether `key` can name a key of the `[Unit]` section, as systemd names them: letters and digits, starting with a capital letter. */
export function isUnitKey(key: string): boolean {
  return /^[A-Z][A-Za-z0-9]*$/.test(key);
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

/** The manager of the machine the extension host runs on, as rbm takes it where a file names none: launchd on macOS, systemd elsewhere. */
export function managerOf(platform: string): "systemd" | "launchd" {
  return platform === "darwin" ? "launchd" : "systemd";
}
