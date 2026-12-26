import assert from "node:assert/strict";
import { test } from "node:test";
import { suggest, variableNames, valuesOf } from "../../rbm/complete.ts";
import { read, setting } from "../../rbm/file.ts";
import { DOTTED, EXAMPLE, INLINE, after } from "./fixtures.ts";

const end = (text: string): number => text.length;

/** The labels offered in `text` at `at`. */
function labels(
  text: string,
  at: number,
  around: { scripts?: string[]; submodules?: string[] } = {},
): string[] {
  return suggest(read(text), at, around).map((one) => one.label);
}

test("at the top of an empty file the four tables are offered, each as a snippet", () => {
  const offered = suggest(read(""), 0);
  assert.deepEqual(
    offered.map((one) => one.label),
    ["submodules", "systemd", "default", "services"],
  );
  for (const one of offered) {
    assert.equal(one.kind, "setting");
    assert.ok(one.insert !== undefined && one.insert !== one.label);
  }
  assert.ok(offered[3].insert?.includes("[[services]]"));
  assert.ok(offered[1].insert?.includes("[systemd]"));
});

test("a table offers what it does not have yet", () => {
  // The cursor at the end of the template is in `[default]`.
  assert.deepEqual(labels(EXAMPLE, end(EXAMPLE)), [
    "user",
    "group",
    "home",
    "shell",
    "environment",
  ]);
  const systemd = '[systemd]\nunit_dir = "/x"\n';
  assert.deepEqual(labels(systemd, end(systemd)), ["wanted_by"]);
  const [wanted] = suggest(read(systemd), end(systemd));
  assert.equal(wanted.detail, "string, default `multi-user.target`");
  assert.ok(wanted.documentation?.includes("brings the services up at boot"));
});

test("a header offers the tables not opened yet", () => {
  // `submodules` is no table, and one that is open is not offered again.
  assert.deepEqual(labels(EXAMPLE, after(EXAMPLE, "[def")), ["[[services]]"]);
  const systemd = '[systemd]\nunit_dir = "/x"\n';
  assert.deepEqual(labels(systemd, 2), ["[default]", "[[services]]"]);
  const [first] = suggest(read(systemd), 2);
  // What is written replaces the whole header, and goes in as it is.
  assert.deepEqual(first.replace, { start: 0, end: 9 });
  assert.equal(first.insert, undefined);
  assert.equal(first.kind, "table");
});

test("after a dot under `[default]` the variables go on: the file's own first", () => {
  const file = read(DOTTED);
  assert.deepEqual(variableNames(file), ["B_VAR", "ROS_DOMAIN_ID"]);
  // On the name of a dotted key, the others of the file are offered next to it.
  const onName = suggest(file, after(DOTTED, "environment."));
  assert.deepEqual(
    onName.map((one) => one.label),
    ["B_VAR", "ROS_DOMAIN_ID"],
  );
  assert.ok(onName.every((one) => one.kind === "variable"));
  // The same under a service: the one being typed is a match, and the other one is offered too.
  assert.deepEqual(
    suggest(file, after(DOTTED, "environment.B_V")).map((one) => one.label),
    ["B_VAR", "ROS_DOMAIN_ID"],
  );
  // The variables of a file are read wherever they are written: a table of their own too.
  assert.deepEqual(variableNames(read(EXAMPLE)), []);
});

test("a setting that takes some values offers them, in quotes unless a boolean", () => {
  const typed = "[default]\nrestart = ";
  const restart = suggest(read(typed), end(typed));
  assert.deepEqual(
    restart.map((one) => one.label),
    ["always", "on-failure", "on-abort", "no"],
  );
  assert.equal(restart[0].insert, '"always"');
  assert.equal(restart[0].kind, "value");
  const service = '[[services]]\nname = "a"\ncommand = "x"\n';
  const enable = suggest(
    read(`${service}enable = `),
    end(`${service}enable = `),
  );
  assert.deepEqual(
    enable.map((one) => one.label),
    ["true", "false"],
  );
  assert.equal(enable[0].insert, "true");
  const start = suggest(read(`${service}start = `), end(`${service}start = `));
  assert.deepEqual(
    start.map((one) => one.label),
    ["auto", "manual"],
  );
  assert.equal(start[1].insert, '"manual"');
  // A setting that takes any value offers nothing.
  assert.deepEqual(
    labels(`${service}command = `, end(`${service}command = `)),
    [],
  );
});

test("what the machine has is offered for the paths: scripts and submodules", () => {
  const scripts = "/opt/ros/jazzy/setup.bash";
  const at = after('[default]\nsource_scripts = ["', '["');
  const offered = suggest(read('[default]\nsource_scripts = ["'), at, {
    scripts: [scripts],
  });
  assert.deepEqual(
    offered.map((one) => one.label),
    [scripts],
  );
  // A path is a string too: it goes in between quotes.
  assert.equal(offered[0].insert, `"${scripts}"`);
  assert.deepEqual(
    labels('submodules = ["', 14, { submodules: ["src/driver_ws"] }),
    ["src/driver_ws"],
  );
  assert.deepEqual(labels('[default]\nsource_scripts = ["', 28), []);
});

test("`requires` offers the other services of the file, by their names", () => {
  const text = DOTTED.replace(
    'environment.B_VAR = "y"',
    'environment.B_VAR = "y"\nrequires = []',
  );
  const file = read(text);
  const requires = file.services[1].leaves.find(
    (leaf) => leaf.path[0] === "requires",
  );
  assert.ok(requires);
  assert.deepEqual(valuesOf("requires", file, {}, requires.entry), ["a"]);
  assert.deepEqual(
    suggest(file, after(text, "requires = [")).map((one) => [
      one.label,
      one.insert,
    ]),
    [["a", '"a"']],
  );
  // A service of a list counts the others of the list.
  const inline = read(INLINE);
  const listener = inline.services[1].leaves.find(
    (leaf) => leaf.path[0] === "requires",
  );
  assert.deepEqual(valuesOf("requires", inline, {}, listener?.entry ?? null), [
    "talker",
  ]);
});

test("inside an inline service its own settings are offered, less what it says", () => {
  const talker = labels(INLINE, after(INLINE, '{ name = "talker",'));
  for (const had of ["name", "command", "environment"])
    assert.ok(!talker.includes(had), had);
  assert.ok(talker.includes("requires"));
  // The next item is another service: what the first one says does not count here.
  const listener = labels(INLINE, after(INLINE, '{ name = "listener",'));
  assert.ok(listener.includes("environment"));
  assert.ok(!listener.includes("requires"));
  assert.ok(!listener.includes("command"));
  // The variables of its environment are the file's.
  const text =
    'services = [{ name = "talker", command = "x", environment = {  } }]\n\n[default]\nenvironment.ROS_DOMAIN_ID = 0\n';
  assert.deepEqual(labels(text, after(text, "environment = { ")), [
    "ROS_DOMAIN_ID",
  ]);
});

test("a setting typed halfway is offered whole; one written already is not", () => {
  const halfway = suggest(
    read("[systemd]\nuni\n"),
    after("[systemd]\nuni", "uni"),
  );
  assert.deepEqual(
    halfway.map((one) => one.label),
    ["unit_dir", "wanted_by"],
  );
  // The word typed so far is what the completion replaces.
  assert.deepEqual(halfway[0].replace, { start: 10, end: 13 });
  assert.equal(halfway[0].insert, "unit_dir");
  assert.ok(halfway[0].detail?.startsWith("path, default"));
  // A table of the file is not a setting of the top.
  assert.ok(!labels(EXAMPLE, end(EXAMPLE)).includes("default"));
  assert.equal(setting(read(EXAMPLE).leaves, "services"), undefined);
});
