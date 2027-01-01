/**
 * The family of a workspace, read from the files as rbm reads them: the
 * rbm.toml at hand, those above it, and what each registers below it, with
 * the services each declares. The file system is whatever VS Code reaches, over
 * Remote-SSH too; no rbm is needed for this, only for what the services do.
 */

import { scalar } from "../toml/scan.ts";
import {
  type RbmFile,
  type Service,
  read,
  serviceLine,
  setting,
  stringsOf,
} from "./file.ts";
import { check } from "./check.ts";
import { managerOf, unitFileName } from "./schema.ts";

/** The name of the file of a workspace. */
export const FILE = "rbm.toml";

/** How far down registered workspaces are followed. */
export const LIMIT = 32;

/** What is needed of a file system: every call goes through VS Code, so it works wherever the files are. */
export interface FileSystem {
  kind(path: string): Promise<"file" | "directory" | "none">;
  read(path: string): Promise<string>;
  entries(directory: string): Promise<[string, "file" | "directory"][]>;
}

export interface ServiceInfo {
  /** As the command line takes it: the name of the unit without its suffix. */
  name: string;
  unit: string;
  description: string | null;
  command: string | null;
  /** The units that must be up first, as the file names them. */
  requires: string[];
  /** The line of the file its name is on. */
  line: number;
}

/** `workspace` when its file reads; `missing` where there is none; `unreadable` when rbm refuses it. */
export type NodeState = "workspace" | "missing" | "unreadable";

export interface Node {
  directory: string;
  /** Its rbm.toml, or null where there is none. */
  file: string | null;
  state: NodeState;
  /** Why its file cannot be read, as the diagnostics say it. */
  error: string | null;
  /** The services its file declares, in the order of the text. */
  services: ServiceInfo[];
  /** What it registers, in the order of its file, and what else stands below it. */
  children: Node[];
  /** The entry as the file above writes it; null for a root, and for a workspace the one above does not register. */
  entry: string | null;
  /** How far below a root it is. */
  depth: number;
}

/** A path with `/`, its `.` and `..` resolved on paper: what `directory` joined with `relative` names. */
export function resolve(directory: string, relative: string): string {
  const parts: string[] = [];
  for (const part of `${directory}/${relative}`.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/** The directory a path is in; null above the root. */
export function parent(path: string): string | null {
  const cut = path.endsWith("/") ? path.slice(0, -1) : path;
  const at = cut.lastIndexOf("/");
  return at <= 0 ? null : cut.slice(0, at);
}

/** Whether `directory` is `below` or a directory above it. */
export function contains(directory: string, below: string): boolean {
  return (
    directory === below ||
    below.startsWith(`${directory === "/" ? "" : directory}/`)
  );
}

/** The rbm.toml files from `directory` up to the root, the nearest first. */
export async function above(
  directory: string,
  fs: FileSystem,
): Promise<string[]> {
  const found: string[] = [];
  for (
    let current: string | null = resolve(directory, "");
    current !== null;
    current = parent(current)
  ) {
    const candidate = `${current}/${FILE}`;
    if ((await fs.kind(candidate)) === "file") found.push(candidate);
  }
  return found;
}

/** The workspaces directly below `directory`: those of its folders that have an rbm.toml. */
export async function below(
  directory: string,
  fs: FileSystem,
): Promise<string[]> {
  const found: string[] = [];
  for (const [name, kind] of await fs.entries(directory)) {
    if (kind !== "directory" || name.startsWith(".")) continue;
    const candidate = `${resolve(directory, "")}/${name}/${FILE}`;
    if ((await fs.kind(candidate)) === "file") found.push(candidate);
  }
  return found;
}

/** What a service of a file says of itself. */
function info(service: Service, file: RbmFile): ServiceInfo | null {
  const name = service.name?.value?.text;
  if (name === undefined || name === null) return null;
  const says = (setting: string): string | null =>
    scalar(
      service.leaves.find(
        (leaf) => leaf.path.length === 1 && leaf.path[0] === setting,
      )?.value,
    );
  return {
    name: name.replace(/\.service$/, ""),
    unit: unitFileName(name),
    description: says("description"),
    command: says("command"),
    requires: stringsOf(
      service.leaves.find(
        (leaf) => leaf.path.length === 1 && leaf.path[0] === "requires",
      )?.value,
    ),
    line: serviceLine(file, service),
  };
}

/** What stands in `directory`, which the file above registers as `entry`. */
async function registered(
  directory: string,
  entry: string,
  fs: FileSystem,
  seen: Set<string>,
  depth: number,
): Promise<Node> {
  const standing = { directory, file: null, entry, depth } as const;
  if (depth > LIMIT || seen.has(directory))
    return {
      ...standing,
      state: "unreadable",
      error:
        depth > LIMIT
          ? "registered deeper than this extension follows"
          : "registered on the way down already",
      services: [],
      children: [],
    };
  const file = `${directory}/${FILE}`;
  if (
    (await fs.kind(directory)) !== "directory" ||
    (await fs.kind(file)) !== "file"
  ) {
    return {
      ...standing,
      state: "missing",
      error: null,
      services: [],
      children: [],
    };
  }
  return workspace(file, fs, seen, entry, depth);
}

/** The workspace of `file`, with what it registers below it. */
export async function workspace(
  file: string,
  fs: FileSystem,
  seen = new Set<string>(),
  entry: string | null = null,
  depth = 0,
): Promise<Node> {
  const directory = parent(file) ?? "/";
  seen.add(directory);
  const standing = { directory, file, entry, depth };
  let text: string;
  try {
    text = await fs.read(file);
  } catch (error) {
    return {
      ...standing,
      state: "unreadable",
      error: (error as Error).message,
      services: [],
      children: [],
    };
  }
  const model = read(text);
  // A file rbm refuses is not a workspace: none of what it says counts, as with rbm.
  const refusal = check(text, directory, managerOf(process.platform)).find(
    (finding) => finding.severity === "error",
  );
  if (refusal)
    return {
      ...standing,
      state: "unreadable",
      error: refusal.message,
      services: [],
      children: [],
    };
  const children: Node[] = [];
  for (const path of stringsOf(setting(model.leaves, "submodules")?.value)) {
    children.push(
      await registered(resolve(directory, path), path, fs, seen, depth + 1),
    );
  }
  return {
    ...standing,
    state: "workspace",
    error: null,
    services: model.services.flatMap((service) => info(service, model) ?? []),
    children,
  };
}

/** Whether `directory` is a directory below `of`. */
export function isBelow(directory: string, of: string): boolean {
  return contains(of, directory) && directory !== of;
}

/** The path of `directory` under `of`, as the rbm.toml of `of` writes it; null where it is not under it. */
export function relative(of: string, directory: string): string | null {
  if (!isBelow(directory, of)) return null;
  return directory.slice(of === "/" ? 1 : of.length + 1);
}

/**
 * The trees of `trees` as one forest: a workspace registered by another stands
 * under it; one that is inside another it is not registered by, under the
 * nearest one above it, as a workspace the file there does not know of. What
 * stands where is said again: under another root, a workspace is as deep as
 * it stands there. The trees given are left as they are.
 */
export function forest(trees: Node[]): Node[] {
  const all = new Map<string, Node>();
  const walk = (node: Node): void => {
    if (all.has(node.directory)) return;
    all.set(node.directory, node);
    node.children.forEach(walk);
  };
  trees.forEach(walk);
  const registeredBy = new Set(
    [...all.values()].flatMap((node) =>
      node.children.map((child) => child.directory),
    ),
  );
  const roots = [...all.values()].filter(
    (node) => !registeredBy.has(node.directory),
  );
  const tops = roots.filter(
    (node) =>
      ![...all.values()].some((other) =>
        isBelow(node.directory, other.directory),
      ),
  );
  const hung = new Map<Node, Node[]>();
  for (const node of roots) {
    if (tops.includes(node)) continue;
    // The nearest one above it: the longest path that still holds it.
    const above = [...all.values()]
      .filter((other) => isBelow(node.directory, other.directory))
      .sort((a, b) => b.directory.length - a.directory.length)[0];
    if (above) hung.set(above, [...(hung.get(above) ?? []), node]);
  }
  const place = (node: Node, depth: number): Node => ({
    ...node,
    depth,
    children: [...node.children, ...(hung.get(node) ?? [])].map((child) =>
      place(child, depth + 1),
    ),
  });
  return tops.map((top) => place(top, 0));
}
