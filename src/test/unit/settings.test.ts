import assert from "node:assert/strict";
import { test } from "node:test";
import { read } from "../../rbm/file.ts";
import {
  GROUPS,
  change,
  choicesOf,
  fallbackOf,
  refusalOf,
  rowsOf,
  written,
} from "../../rbm/settings.ts";
import { SERVICE, type Setting } from "../../rbm/schema.ts";
import { stringLiteral } from "../../toml/scan.ts";
import { TABLES, edited } from "./fixtures.ts";

/** A file as the list meets them: a service in a list, `[default]` with a table of variables, a service with settings of its own. */
const FILE = `services = [{ name = "listener", command = "ros2 run demo_nodes_cpp listener", requires = ["talker"] }]

[default]
restart = "always"
source_scripts = ["/opt/ros/jazzy/setup.bash"]

[default.environment]
ROS_DOMAIN_ID = 0

[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
environment = { RCUTILS_COLORIZED_OUTPUT = "0" }
start = "manual"
enable = false
`;

/** The setting of a service by its name. */
function field(name: string): Setting {
  const found = SERVICE.find((one) => one.name === name);
  if (!found) throw new Error(`${name} is not a setting of a service`);
  return found;
}

test("every setting of a service but `options` is in the list, and once", () => {
  const listed = GROUPS.flatMap((group) => group.names);
  assert.deepEqual(
    [...listed].sort(),
    SERVICE.map((one) => one.name)
      .filter((name) => name !== "options")
      .sort(),
  );
  assert.equal(new Set(listed).size, listed.length);
});

test("a row says what the service has, its own or what `[default]` gives it", () => {
  const file = read(FILE);
  const talker = file.services[1];
  const rows = rowsOf(file, talker);
  const byName = Object.fromEntries(rows.map((row) => [row.setting.name, row]));
  // As it is typed, without the quotes of the file.
  assert.equal(byName.command.own, "ros2 run demo_nodes_cpp talker");
  assert.equal(byName.command.inherited, null);
  assert.equal(byName.start.own, "manual");
  assert.equal(byName.enable.own, "false");
  assert.equal(byName.restart.own, null);
  assert.equal(byName.restart.inherited, "always");
  assert.equal(byName.source_scripts.inherited, "/opt/ros/jazzy/setup.bash");
  assert.equal(byName.environment.own, "RCUTILS_COLORIZED_OUTPUT = 0");
  assert.equal(byName.environment.inherited, "ROS_DOMAIN_ID = 0");
  assert.equal(byName.user.own, null);
  assert.equal(byName.user.inherited, null);
  // Under the heading of its group, at the first row of it.
  assert.deepEqual(
    rows.filter((row) => row.heading !== null).map((row) => row.heading),
    ["The service", "How it starts and stops", "Where it runs"],
  );
  // A service in the list: the same.
  const listener = Object.fromEntries(
    rowsOf(file, file.services[0]).map((row) => [row.setting.name, row]),
  );
  assert.equal(listener.requires.own, "talker");
  assert.equal(listener.restart.inherited, "always");
  assert.equal(listener.environment.inherited, "ROS_DOMAIN_ID = 0");
});

test("what is typed is written as TOML writes it, and nothing typed takes the setting out", () => {
  assert.equal(
    written(field("command"), "ros2 launch demo talker.launch.py"),
    '"ros2 launch demo talker.launch.py"',
  );
  // Typed as TOML writes a string already: as typed.
  assert.equal(written(field("command"), "'ros2 run a a'"), "'ros2 run a a'");
  assert.equal(written(field("command"), 'say "hi"'), '"say \\"hi\\""');
  assert.equal(written(field("command"), "  "), null);
  assert.equal(written(field("restart_sec"), " 5 "), "5");
  assert.equal(written(field("restart_sec"), "later"), '"later"');
  assert.equal(written(field("enable"), "false"), "false");
  assert.equal(written(field("start"), "manual"), '"manual"');
  assert.equal(
    written(field("requires"), "talker, other.service"),
    '["talker", "other.service"]',
  );
  assert.equal(written(field("requires"), " , "), null);
  assert.equal(written(field("home"), "/home/rob"), '"/home/rob"');
});

test("a text is written as TOML writes a string", () => {
  assert.equal(stringLiteral("ros2 run a a"), '"ros2 run a a"');
  assert.equal(stringLiteral('"a b"'), '"a b"');
  assert.equal(stringLiteral("'a b'"), "'a b'");
  // Not a string alone: in quotes of its own, what was typed kept.
  assert.equal(stringLiteral("7"), '"7"');
  assert.equal(stringLiteral('"a" # a note'), '"\\"a\\" # a note"');
  // Another line: written as an escape, on the line of the setting.
  assert.equal(stringLiteral("a\nb"), '"a\\nb"');
});

test("a name is checked as the name of a unit, and a command is not empty", () => {
  assert.equal(refusalOf(field("name"), "talker-2"), undefined);
  assert.match(refusalOf(field("name"), "talker 2") ?? "", /Letters, digits/);
  assert.match(
    refusalOf(field("name"), "-talker") ?? "",
    /starting with a letter or a digit/,
  );
  assert.equal(
    refusalOf(field("command"), "   "),
    "The command must not be empty",
  );
  assert.equal(refusalOf(field("command"), "ros2 run a a"), undefined);
  assert.equal(refusalOf(field("description"), ""), undefined);
});

test("the few values a setting takes, and what it has where nothing says", () => {
  assert.deepEqual(
    choicesOf(field("start")).map((one) => one.value),
    ["auto", "manual"],
  );
  assert.deepEqual(
    choicesOf(field("enable")).map((one) => one.value),
    ["true", "false"],
  );
  assert.deepEqual(
    choicesOf(field("restart")).map((one) => one.value),
    ["always", "on-failure", "on-abort", "no"],
  );
  assert.deepEqual(choicesOf(field("command")), []);
  assert.equal(fallbackOf(field("start")), "auto");
  assert.equal(fallbackOf(field("user")), "whoever deploys the file");
  assert.equal(fallbackOf(field("command")), "not set");
});

test("a setting is changed where it is written, keeping what stands around it", () => {
  const file = read(FILE);
  const talker = file.services[1];
  const [edit] = change(file, talker, "start", '"auto"');
  assert.equal(
    edited(FILE, [edit]),
    FILE.replace('start = "manual"', 'start = "auto"'),
  );
  const [number] = change(file, talker, "enable", "true");
  assert.equal(
    edited(FILE, [number]),
    FILE.replace("enable = false", "enable = true"),
  );
});

test("a setting the service does not say goes on a line of its own, at the end of its table", () => {
  const file = read(FILE);
  const talker = file.services[1];
  const [edit] = change(file, talker, "stop", '"manual"');
  assert.equal(
    edited(FILE, [edit]),
    FILE.replace("enable = false\n", 'enable = false\nstop = "manual"\n'),
  );
});

test("a setting is taken out of a service with its line", () => {
  const file = read(FILE);
  const talker = file.services[1];
  const [gone] = change(file, talker, "start", null);
  assert.equal(edited(FILE, [gone]), FILE.replace('start = "manual"\n', ""));
  // Nothing the service says: nothing to do.
  assert.deepEqual(change(file, talker, "stop", null), []);
  // The last line of a file that has no line break at its end: the line alone goes, and the one before keeps its own.
  const unbroken = read(
    '[[services]]\nname = "a"\ncommand = "b"\nstart = "manual"',
  );
  const [last] = change(unbroken, unbroken.services[0], "start", null);
  assert.equal(
    edited(unbroken.text, [last]),
    '[[services]]\nname = "a"\ncommand = "b"\n',
  );
});

test("a service in a list has its setting inside its inline table", () => {
  const file = read(FILE);
  const listener = file.services[0];
  const [inside] = change(file, listener, "start", '"manual"');
  assert.equal(
    edited(FILE, [inside]),
    FILE.replace(
      'requires = ["talker"] }',
      'requires = ["talker"], start = "manual" }',
    ),
  );
  const [replaced] = change(file, listener, "requires", '["talker", "other"]');
  assert.equal(
    edited(FILE, [replaced]),
    FILE.replace('requires = ["talker"]', 'requires = ["talker", "other"]'),
  );
  const [out] = change(file, listener, "requires", null);
  assert.equal(
    edited(FILE, [out]),
    FILE.replace(', requires = ["talker"]', ""),
  );
  // A pair in the middle goes with the comma behind it.
  const file3 = read(
    'services = [{ name = "a", command = "b", start = "manual", stop = "manual" }]\n',
  );
  const [middle] = change(file3, file3.services[0], "command", null);
  assert.equal(
    edited(file3.text, [middle]),
    'services = [{ name = "a", start = "manual", stop = "manual" }]\n',
  );
});

test("what the last service has in a table under it is its own too", () => {
  const file = read(TABLES);
  const service = file.services[0];
  const rows = rowsOf(file, service);
  assert.equal(
    rows.find((row) => row.setting.name === "environment")?.own,
    "A_VAR = x",
  );
  assert.equal(
    rows.find((row) => row.setting.name === "environment")?.inherited,
    "ROS_DOMAIN_ID = 0, RCUTILS_COLORIZED_OUTPUT = 1",
  );
  assert.equal(
    rows.find((row) => row.setting.name === "restart")?.inherited,
    "always",
  );
});
