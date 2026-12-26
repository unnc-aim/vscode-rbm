import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type FileSystem,
  type Node,
  above,
  below,
  contains,
  forest,
  isBelow,
  parent,
  relative,
  resolve,
  workspace,
} from "../../rbm/family.ts";

const ROOT = "/home/rob/robot_ws";
const TALKER = `submodules = ["src/a"]\n\n[[services]]\nname = "talker"\ncommand = "ros2 run demo_nodes_cpp talker"\ndescription = "Talks"\n`;
const DRIVER = `[[services]]\nname = "driver"\ncommand = "ros2 run a driver"\ndescription = "Drives"\n`;

/** A file system in the memory of the test. */
class Memory implements FileSystem {
  private readonly files = new Map<string, string>();
  private readonly directories = new Set<string>();

  constructor(files: Record<string, string>) {
    for (const [path, text] of Object.entries(files)) {
      this.files.set(path, text);
      for (let dir = parent(path); dir; dir = parent(dir))
        this.directories.add(dir);
    }
  }

  async kind(at: string): Promise<"file" | "directory" | "none"> {
    if (this.files.has(at)) return "file";
    return this.directories.has(at) ? "directory" : "none";
  }

  async read(path: string): Promise<string> {
    const text = this.files.get(path);
    if (text === undefined) throw new Error(`ENOENT: ${path}`);
    return text;
  }

  async entries(directory: string): Promise<[string, "file" | "directory"][]> {
    const found = new Map<string, "file" | "directory">();
    for (const path of this.files.keys())
      if (parent(path) === directory)
        found.set(path.slice(directory.length + 1), "file");
    for (const dir of this.directories)
      if (parent(dir) === directory)
        found.set(dir.slice(directory.length + 1), "directory");
    return [...found];
  }
}

const files = {
  [`${ROOT}/rbm.toml`]: TALKER,
  [`${ROOT}/src/a/rbm.toml`]: DRIVER,
  // Below the workspace, but not registered by it.
  [`${ROOT}/src/b/rbm.toml`]:
    '[[services]]\nname = "loose"\ncommand = "ros2 run b b"\n',
  [`${ROOT}/tools/c/rbm.toml`]: '[default]\nrestart = "no"\n',
  // A hidden directory is not one to look into.
  [`${ROOT}/.build/rbm.toml`]: "not to be read\n",
  [`${ROOT}/broken/rbm.toml`]: "[default]\nnonsense = 1\n",
  ["/home/rob/other/rbm.toml"]: '[[services]]\nname = "other"\ncommand = "x"\n',
};

const shape = (node: Node) => [
  node.directory,
  node.state,
  node.entry,
  node.depth,
  node.services.map((one) => one.name),
];

test("paths are resolved on paper, as `/` and `..` name them", () => {
  assert.equal(resolve("/a/b", "../c"), "/a/c");
  assert.equal(resolve("/a/b", ""), "/a/b");
  assert.equal(resolve("relative", ""), "/relative");
  assert.equal(resolve("/a/b", "./c/"), "/a/b/c");
  assert.equal(parent("/a/b/"), "/a");
  assert.equal(parent("/a"), null);
  assert.equal(parent("/"), null);
  assert.equal(contains("/a", "/a"), true);
  assert.equal(contains("/a", "/a/b/c"), true);
  assert.equal(contains("/a/b", "/a"), false);
  assert.equal(contains("/a/bc", "/a/b"), false);
  assert.equal(contains("/", "/x"), true);
  assert.equal(isBelow("/a/b", "/a"), true);
  assert.equal(isBelow("/a", "/a"), false);
  assert.equal(isBelow("/a", "/a/b"), false);
  assert.equal(relative("/a", "/a/b/c"), "b/c");
  assert.equal(relative("/", "/a"), "a");
  assert.equal(relative("/a/b", "/a/b"), null);
  assert.equal(relative("/a/b", "/a/c"), null);
});

test("the rbm.toml files above a directory, the nearest first, up to the root", async () => {
  const fs = new Memory(files);
  assert.deepEqual(await above(`${ROOT}/src/a`, fs), [
    `${ROOT}/src/a/rbm.toml`,
    `${ROOT}/rbm.toml`,
  ]);
  // A directory without one of its own is a workspace by the one above it.
  assert.deepEqual(await above(`${ROOT}/build`, fs), [`${ROOT}/rbm.toml`]);
  assert.deepEqual(await above("/home/rob/other", fs), [
    "/home/rob/other/rbm.toml",
  ]);
  assert.deepEqual(await above("/tmp", fs), []);
});

test("the workspaces directly below a directory: its folders with an rbm.toml, the hidden ones left alone", async () => {
  const fs = new Memory(files);
  assert.deepEqual(await below(`${ROOT}/src`, fs), [
    `${ROOT}/src/a/rbm.toml`,
    `${ROOT}/src/b/rbm.toml`,
  ]);
  // `src` and `tools` have none of their own: what is below them is not directly below, and `.build` is hidden.
  assert.deepEqual(await below(ROOT, fs), [`${ROOT}/broken/rbm.toml`]);
  assert.deepEqual(await below(`${ROOT}/tools`, fs), [
    `${ROOT}/tools/c/rbm.toml`,
  ]);
});

test("a workspace is read from its file: its services, and what it registers below it", async () => {
  const node = await workspace(`${ROOT}/rbm.toml`, new Memory(files));
  assert.deepEqual(shape(node), [ROOT, "workspace", null, 0, ["talker"]]);
  assert.equal(node.file, `${ROOT}/rbm.toml`);
  assert.equal(node.error, null);
  assert.deepEqual(node.children.map(shape), [
    [`${ROOT}/src/a`, "workspace", "src/a", 1, ["driver"]],
  ]);
  const [driver] = node.children[0].services;
  assert.deepEqual(driver, {
    name: "driver",
    unit: "driver.service",
    description: "Drives",
    command: "ros2 run a driver",
    requires: [],
    line: 1,
  });
  // The line of a service is that of its name.
  assert.equal(node.services[0].line, 3);
});

test("a registered directory without a file is missing; one rbm refuses is unreadable, and says why", async () => {
  const registered = `submodules = ["src/none", "broken"]\n`;
  const node = await workspace(
    `${ROOT}/rbm.toml`,
    new Memory({ ...files, [`${ROOT}/rbm.toml`]: registered }),
  );
  assert.deepEqual(node.children.map(shape), [
    [`${ROOT}/src/none`, "missing", "src/none", 1, []],
    [`${ROOT}/broken`, "unreadable", "broken", 1, []],
  ]);
  assert.equal(node.children[0].error, null);
  assert.equal(
    node.children[1].error,
    "unknown field `nonsense`, expected one of `user`, `group`, `home`, `shell`, `restart`, `restart_sec`, `source_scripts`, `environment`",
  );
  // A file that cannot be read at all says that instead.
  const failing = {
    kind: async () => "file" as const,
    read: async () => {
      throw new Error("EACCES: permission denied");
    },
    entries: async () => [],
  };
  const denied = await workspace(`${ROOT}/rbm.toml`, failing);
  assert.equal(denied.state, "unreadable");
  assert.equal(denied.error, "EACCES: permission denied");
  // What such a file says of services does not count.
  assert.deepEqual(denied.services, []);
});

test("a registration deeper than the extension follows is cut", async () => {
  // Deeper than the extension follows.
  const chain: Record<string, string> = {};
  let path = "/deep";
  for (let i = 0; i < 36; i++) {
    chain[`${path}/rbm.toml`] = `submodules = ["d${i}"]\n`;
    path = `${path}/d${i}`;
  }
  chain[`${path}/rbm.toml`] = '[[services]]\nname = "deep"\ncommand = "x"\n';
  let deep = await workspace("/deep/rbm.toml", new Memory(chain));
  let depth = 0;
  while (deep.children.length > 0 && deep.state === "workspace") {
    deep = deep.children[0];
    depth++;
  }
  assert.equal(deep.state, "unreadable");
  assert.equal(depth, 33);
  assert.equal(deep.error, "registered deeper than this extension follows");
});

test("trees of the same family make one forest: a registered workspace under the one that registers it", async () => {
  const fs = new Memory(files);
  const whole = await workspace(`${ROOT}/rbm.toml`, fs);
  const part = await workspace(`${ROOT}/src/a/rbm.toml`, fs);
  assert.equal(part.entry, null);
  // Started from the submodule, it is a root of its own; in the family it is the child.
  assert.deepEqual(forest([part, whole]).map(shape), [
    [ROOT, "workspace", null, 0, ["talker"]],
  ]);
  const [root] = forest([part, whole]);
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0].entry, "src/a");
});

test("a workspace inside another that does not register it stands under it as one the file does not know of", async () => {
  const fs = new Memory(files);
  const whole = await workspace(`${ROOT}/rbm.toml`, fs);
  const loose = await workspace(`${ROOT}/src/b/rbm.toml`, fs);
  assert.deepEqual(shape(loose), [
    `${ROOT}/src/b`,
    "workspace",
    null,
    0,
    ["loose"],
  ]);
  const [root] = forest([loose, whole]);
  assert.equal(root.directory, ROOT);
  // As deep as it stands there: the root it was is not what counts.
  assert.deepEqual(
    root.children.map((child) => [child.directory, child.entry, child.depth]),
    [
      [`${ROOT}/src/a`, "src/a", 1],
      [`${ROOT}/src/b`, null, 1],
    ],
  );
  // A root that moved under another brings what it registers, as deep as it stands now.
  const nested = new Memory({
    ...files,
    [`${ROOT}/src/c/rbm.toml`]: 'submodules = ["d"]\n',
    [`${ROOT}/src/c/d/rbm.toml`]:
      '[[services]]\nname = "inner"\ncommand = "x"\n',
  });
  const inner = await workspace(`${ROOT}/src/c/rbm.toml`, nested);
  assert.equal(inner.children[0]?.depth, 1);
  const [moved] = forest([inner, await workspace(`${ROOT}/rbm.toml`, nested)]);
  assert.deepEqual(
    moved.children.map((child) => [child.directory, child.entry, child.depth]),
    [
      [`${ROOT}/src/a`, "src/a", 1],
      [`${ROOT}/src/c`, null, 1],
    ],
  );
  assert.deepEqual(
    moved.children[1]?.children.map((child) => [child.directory, child.depth]),
    [[`${ROOT}/src/c/d`, 2]],
  );
  // Workspaces with nothing between them are roots each.
  const other = await workspace("/home/rob/other/rbm.toml", fs);
  assert.equal(forest([whole, other]).length, 2);
  assert.deepEqual(forest([]), []);
});
