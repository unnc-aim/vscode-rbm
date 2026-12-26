/**
 * What `rbm` prints with `--json`, read back with every field checked: the CLI
 * may grow, and a document this extension misreads is refused, not guessed at.
 */

/** What a service is doing: `active`, `changing`, `failed`, `inactive`, or `missing` when its unit is not installed. */
export type ServiceState =
  "active" | "changing" | "failed" | "inactive" | "missing";

export interface ServiceStatus {
  /** As the command line takes it: the name of the unit without its suffix. */
  name: string;
  unit: string;
  /** The rbm.toml that declares it. */
  from: string;
  description: string | null;
  command: string | null;
  state: ServiceState;
  /** What systemd says beyond the state, as `running` or `dead`. */
  subState: string | null;
  /** `enabled`, `disabled` or `static`, as systemd says of the unit file. */
  unitFileState: string | null;
  /** Whether the commands that take no names start it, and stop it. */
  start: Policy | null;
  stop: Policy | null;
  enable: boolean | null;
  requires: string[] | null;
  /** What to do about it, where there is something. */
  hint: string | null;
}

/** Whether a service takes part in the commands that name no service. */
export type Policy = "auto" | "manual";

export interface Summary {
  services: number;
  active: number;
  inactive: number;
  failed: number;
  changing: number;
}

export interface Registered {
  /** The entry as the file above writes it. */
  path: string;
  directory: string;
  /** `workspace`, `missing` or `unreadable`. */
  state: string;
  /** Why its file cannot be read. */
  error: string | null;
}

export interface Block {
  directory: string;
  file: string;
  /** Whether it is the workspace the command ran on. */
  own: boolean;
  submodules: Registered[];
}

export interface Status {
  summary: Summary;
  /** The workspace the command ran on. */
  workspace: string | null;
  services: ServiceStatus[];
  /** Every workspace of the family that declares a service; all of them when none does. */
  workspaces: Block[] | null;
}

/** An argument of a launch file, as `rbm add --list` offers it. */
export interface Argument {
  name: string;
  /** Null when the argument has to be given. */
  default: string | null;
  description: string;
}

/** A way to run a package: a launch file, or an executable. */
export interface Way {
  /** `launch` for a launch file, `run` for an executable. */
  how: "launch" | "run";
  /** The launch file as `ros2 launch` names it, or the executable. */
  target: string;
  /** The command line of the service before any argument. */
  command: string;
  /** What the service is named when nothing else is said. */
  name: string;
  description: string;
  /** Whether a service of that name is in the file already. */
  inFile: boolean;
  /** Scripts of the service's own, or null to leave it to `[default]`. */
  sourceScripts: string[] | null;
  arguments: Argument[];
  /** Why the arguments of a launch file could not be read, when they could not. */
  error: string | null;
  /** The parameter files of the package, for an executable. */
  configFiles: string[];
}

export interface Package {
  name: string;
  /** Whether it was installed outside the workspace. */
  external: boolean;
  ways: Way[];
}

export interface Listing {
  workspace: string;
  file: string;
  /** The source scripts of the file that are not there. */
  missing: string[];
  packages: Package[];
}

type Json = unknown;

/** Reads a value of a document, and says which field is not what it should be. */
type Read<T> = (value: Json, field: string) => T;

class Misread extends Error {}

function refuse(field: string, wanted: string): never {
  throw new Misread(`\`${field}\` is not ${wanted}`);
}

function object(value: Json, field: string): Record<string, Json> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    refuse(field, "an object");
  return value as Record<string, Json>;
}

function text(value: Json, field: string): string {
  if (typeof value !== "string") refuse(field, "a string");
  return value;
}

function number(value: Json, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    refuse(field, "a number");
  return value;
}

function flag(value: Json, field: string): boolean {
  if (typeof value !== "boolean") refuse(field, "a boolean");
  return value;
}

/** A list, each element read in turn. */
function list<T>(read: Read<T>): Read<T[]> {
  return (value, field) => {
    if (!Array.isArray(value)) refuse(field, "an array");
    return value.map((one, i) => read(one, `${field}[${i}]`));
  };
}

/** What may be left out or null. */
function maybe<T>(read: Read<T>): Read<T | null> {
  return (value, field) =>
    value === null || value === undefined ? null : read(value, field);
}

/** A field of an object; `fallback` when it is left out. `at` names the object, so that a refusal says which field it is. */
function field<T>(
  object: Record<string, Json>,
  name: string,
  read: Read<T>,
  fallback: T,
  at?: string,
): T {
  const value = object[name];
  return value === undefined
    ? fallback
    : read(value, at ? `${at}.${name}` : name);
}

/** The document rbm printed, as far as it is JSON. */
function document(text: string, command: string): Json {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      `rbm ${command} did not print JSON: ${(error as Error).message}`,
      { cause: error },
    );
  }
}

/** Reads a document with `read`, or says what rbm printed that this extension does not read. */
function read<T>(
  output: string,
  command: string,
  decode: (document: Json) => T,
): T {
  try {
    return decode(document(output, command));
  } catch (error) {
    if (error instanceof Misread)
      throw new Error(
        `rbm ${command} printed what this extension does not read: ${error.message}`,
        { cause: error },
      );
    throw error;
  }
}

const STATES: ServiceState[] = [
  "active",
  "changing",
  "failed",
  "inactive",
  "missing",
];

function state(value: Json, name: string): ServiceState {
  const word = text(value, name) as ServiceState;
  // A state a newer rbm writes is shown as the nearest one this extension knows.
  return STATES.includes(word) ? word : "inactive";
}

const policy: Read<Policy> = (value, name) => {
  const word = text(value, name);
  return word === "manual" ? "manual" : "auto";
};

const summary: Read<Summary> = (value, name) => {
  const count = object(value, name);
  return {
    services: field(count, "services", number, 0, name),
    active: field(count, "active", number, 0, name),
    inactive: field(count, "inactive", number, 0, name),
    failed: field(count, "failed", number, 0, name),
    changing: field(count, "changing", number, 0, name),
  };
};

const service: Read<ServiceStatus> = (value, name) => {
  const one = object(value, name);
  const has = <T>(key: string, read: Read<T>, fallback: T): T =>
    field(one, key, read, fallback, name);
  return {
    name: has("name", text, ""),
    unit: has("unit", text, ""),
    from: has("from", text, ""),
    description: has("description", maybe(text), null),
    command: has("command", maybe(text), null),
    state: has("state", state, "inactive"),
    subState: has("sub_state", maybe(text), null),
    unitFileState: has("unit_file_state", maybe(text), null),
    start: has("start", maybe(policy), null),
    stop: has("stop", maybe(policy), null),
    enable: has("enable", maybe(flag), null),
    requires: has("requires", maybe(list(text)), null),
    hint: has("hint", maybe(text), null),
  };
};

const registered: Read<Registered> = (value, name) => {
  const one = object(value, name);
  const has = <T>(key: string, read: Read<T>, fallback: T): T =>
    field(one, key, read, fallback, name);
  return {
    path: has("path", text, ""),
    directory: has("directory", text, ""),
    state: has("state", text, ""),
    error: has("error", maybe(text), null),
  };
};

const block: Read<Block> = (value, name) => {
  const one = object(value, name);
  const has = <T>(key: string, read: Read<T>, fallback: T): T =>
    field(one, key, read, fallback, name);
  return {
    directory: has("directory", text, ""),
    file: has("file", text, ""),
    own: has("own", flag, false),
    submodules: has("submodules", list(registered), []),
  };
};

/** What `rbm status --json` says. */
export function readStatus(output: string): Status {
  return read(output, "status --json", (value) => {
    const one = object(value, "the document");
    return {
      summary: field(one, "summary", summary, {
        services: 0,
        active: 0,
        inactive: 0,
        failed: 0,
        changing: 0,
      }),
      workspace: field(one, "workspace", maybe(text), null),
      services: field(one, "services", list(service), []),
      workspaces: field(one, "workspaces", maybe(list(block)), null),
    };
  });
}

const argument: Read<Argument> = (value, name) => {
  const one = object(value, name);
  const has = <T>(key: string, read: Read<T>, fallback: T): T =>
    field(one, key, read, fallback, name);
  return {
    name: has("name", text, ""),
    default: has("default", maybe(text), null),
    description: has("description", text, ""),
  };
};

const way: Read<Way> = (value, name) => {
  const one = object(value, name);
  const has = <T>(key: string, read: Read<T>, fallback: T): T =>
    field(one, key, read, fallback, name);
  return {
    how: has("how", text, "") === "run" ? "run" : "launch",
    target: has("target", text, ""),
    command: has("command", text, ""),
    name: has("name", text, ""),
    description: has("description", text, ""),
    inFile: has("in_file", flag, false),
    sourceScripts: has("source_scripts", maybe(list(text)), null),
    arguments: has("arguments", list(argument), []),
    error: has("error", maybe(text), null),
    configFiles: has("config_files", list(text), []),
  };
};

const listed: Read<Package> = (value, name) => {
  const one = object(value, name);
  const has = <T>(key: string, read: Read<T>, fallback: T): T =>
    field(one, key, read, fallback, name);
  return {
    name: has("name", text, ""),
    external: has("external", flag, false),
    ways: has("ways", list(way), []),
  };
};

/** What `rbm add --list` says. */
export function readListing(output: string): Listing {
  return read(output, "add --list", (value) => {
    const one = object(value, "the document");
    return {
      workspace: field(one, "workspace", text, ""),
      file: field(one, "file", text, ""),
      missing: field(one, "missing", list(text), []),
      packages: field(one, "packages", list(listed), []),
    };
  });
}
