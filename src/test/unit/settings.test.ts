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
  testRefusal,
  testSaid,
  written,
} from "../../rbm/settings.ts";
import { HEALTH, type Setting, SERVICE } from "../../rbm/schema.ts";
import { TAKES } from "../../rbm/check.ts";
import { stringLiteral } from "../../toml/scan.ts";
import { CHECKED, MAC, TABLED, TABLES, edited } from "./fixtures.ts";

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

test("every setting of a service but `options` and `unit` is in the list, and once", () => {
  const listed = GROUPS.flatMap((group) => group.names);
  assert.deepEqual(
    [...listed].sort(),
    SERVICE.map((one) => one.name)
      .filter((name) => name !== "options" && name !== "unit")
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
    [
      "The service",
      "How it starts and stops",
      "Where it runs",
      "What makes it healthy",
    ],
  );
  // A service in the list: the same.
  const listener = Object.fromEntries(
    rowsOf(file, file.services[0]).map((row) => [row.setting.name, row]),
  );
  assert.equal(listener.requires.own, "talker");
  assert.equal(listener.restart.inherited, "always");
  assert.equal(listener.environment.inherited, "ROS_DOMAIN_ID = 0");
  // The health check of a service is said by its command, as it is written; `[default]` gives none.
  const checkedFile = read(CHECKED);
  const checked = Object.fromEntries(
    rowsOf(checkedFile, checkedFile.services[0]).map((row) => [
      row.setting.name,
      row,
    ]),
  );
  assert.equal(checked.healthcheck.own, '["PORT", 8765]');
  assert.equal(checked.healthcheck.inherited, null);
  assert.equal(byName.healthcheck.own, null);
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

/** A key of a `healthcheck` by its name. */
function key(name: string): Setting {
  const found = HEALTH.find((one) => one.name === name);
  if (!found) throw new Error(`${name} is not a key of a health check`);
  return found;
}

test("what is typed for a health check is written as TOML writes it", () => {
  // A duration in quotes, a whole number bare.
  assert.equal(written(key("interval"), " 30s "), '"30s"');
  assert.equal(written(key("retries"), " 3 "), "3");
  // The command and what it takes: a port bare, a line in quotes, a program and its arguments word by word.
  assert.equal(written(key("test"), "PORT 8765"), '["PORT", 8765]');
  assert.equal(
    written(key("test"), "PORT localhost:8765"),
    '["PORT", "localhost:8765"]',
  );
  assert.equal(
    written(key("test"), 'CMD-SHELL curl -f "http://localhost"'),
    '["CMD-SHELL", "curl -f \\"http://localhost\\""]',
  );
  assert.equal(
    written(key("test"), 'CMD curl -f "http://localhost"'),
    '["CMD", "curl", "-f", "http://localhost"]',
  );
  assert.equal(
    written(key("test"), "ROS2-TOPIC /joint_states"),
    '["ROS2-TOPIC", "/joint_states"]',
  );
  assert.equal(written(key("test"), "  "), null);
  // What a check says, as it goes into a box: the command, and what it takes joined by blanks.
  assert.deepEqual(testSaid(["PORT", "8765"]), ["PORT", "8765"]);
  assert.deepEqual(testSaid(["CMD", "curl", "-f"]), ["CMD", "curl -f"]);
  assert.deepEqual(testSaid([]), ["", ""]);
});

test("a duration and a whole number are refused as rbm refuses them, and a check's command in its words", () => {
  const duration = "A duration, as `30s`, `5m`, `1m30s` or `2h`";
  assert.equal(refusalOf(key("interval"), "x"), duration);
  assert.equal(refusalOf(key("interval"), "0s"), "At least `1s`");
  assert.equal(refusalOf(key("interval"), "25h"), "At most `24h`");
  assert.equal(refusalOf(key("interval"), "30s"), undefined);
  // The start period may be nothing, and is so by default.
  assert.equal(refusalOf(key("start_period"), ""), undefined);
  assert.equal(refusalOf(key("start_period"), "0s"), undefined);
  assert.equal(refusalOf(key("retries"), "0"), "At least 1");
  assert.equal(refusalOf(key("retries"), "x"), "A whole number");
  assert.equal(refusalOf(key("retries"), "-1"), "A whole number");
  assert.equal(refusalOf(key("retries"), "5"), undefined);
  // The command of the check: what each takes, in the words of the file's diagnostics.
  assert.equal(testRefusal("PORT", "x"), "`x` is no port");
  // What is typed goes in as it is written: a number as a number, so refused as one.
  assert.equal(testRefusal("PORT", "0"), "a port is from 1 to 65535");
  assert.equal(testRefusal("PORT", "8765"), undefined);
  assert.equal(testRefusal("PORT", ""), TAKES);
  assert.equal(testRefusal("CMD-SHELL", "a b"), undefined);
  assert.equal(
    testRefusal("URL", "https://localhost/"),
    "an https address is checked with a `CMD` check and curl",
  );
  assert.equal(
    testRefusal("ROS1-ACTION", "/navigate"),
    "`ROS1-ACTION` is no command: ROS 1 lists no actions",
  );
  assert.equal(
    testRefusal("CMD", "true && x"),
    "`&&` joins commands in a `CMD-SHELL` line; `test` takes one command",
  );
});

test("a key of a health check goes where the service writes the check: on a dotted line", () => {
  const file = read(FILE);
  const talker = file.services[1];
  // Nothing said of a check yet: the first line goes at the end of the service.
  const [first] = change(file, talker, "healthcheck.test", '["PORT", 8765]');
  assert.equal(
    edited(FILE, [first]),
    FILE.replace(
      "enable = false\n",
      'enable = false\nhealthcheck.test = ["PORT", 8765]\n',
    ),
  );
  // The lines after it go under the last line the service writes the check on.
  const dotted = read(
    FILE.replace(
      "enable = false\n",
      'enable = false\nhealthcheck.test = ["PORT", 8765]\nhealthcheck.start_period = "10s"\n',
    ),
  );
  const [line] = change(
    dotted,
    dotted.services[1],
    "healthcheck.interval",
    '"30s"',
  );
  assert.equal(
    edited(dotted.text, [line]),
    dotted.text.replace(
      'healthcheck.start_period = "10s"\n',
      'healthcheck.start_period = "10s"\nhealthcheck.interval = "30s"\n',
    ),
  );
  // A line that is there is changed where it is, and taken out with its line; nothing to take out, nothing done.
  const [replaced] = change(
    dotted,
    dotted.services[1],
    "healthcheck.test",
    '["LOG", "up"]',
  );
  assert.equal(
    edited(dotted.text, [replaced]),
    dotted.text.replace(
      'healthcheck.test = ["PORT", 8765]',
      'healthcheck.test = ["LOG", "up"]',
    ),
  );
  const [out] = change(
    dotted,
    dotted.services[1],
    "healthcheck.start_period",
    null,
  );
  assert.equal(
    edited(dotted.text, [out]),
    FILE.replace(
      "enable = false\n",
      'enable = false\nhealthcheck.test = ["PORT", 8765]\n',
    ),
  );
  assert.deepEqual(
    change(dotted, dotted.services[1], "healthcheck.timeout", null),
    [],
  );
  // The whole check goes with its lines, one edit for each.
  const gone = change(dotted, dotted.services[1], "healthcheck", null);
  assert.equal(gone.length, 2);
  assert.equal(edited(dotted.text, gone), FILE);
  // A service in a list gets its check as an inline table of its own.
  const listener = file.services[0];
  const [inline] = change(file, listener, "healthcheck.test", '["PORT", 8765]');
  assert.equal(
    edited(FILE, [inline]),
    FILE.replace(
      'requires = ["talker"] }',
      'requires = ["talker"], healthcheck = { test = ["PORT", 8765] } }',
    ),
  );
});

test("a key of a health check goes where the service writes the check: in a table of its own", () => {
  const file = read(TABLED);
  const talker = file.services[0];
  const [replaced] = change(file, talker, "healthcheck.interval", '"1m"');
  assert.equal(
    edited(TABLED, [replaced]),
    TABLED.replace('interval = "30s"', 'interval = "1m"'),
  );
  // A key that is not there goes on a line of the table.
  const [added] = change(file, talker, "healthcheck.timeout", '"9s"');
  assert.equal(
    edited(TABLED, [added]),
    TABLED.replace('interval = "30s"\n', 'interval = "30s"\ntimeout = "9s"\n'),
  );
  // The whole check goes with its table, and the blank line over its header.
  const edits = change(file, talker, "healthcheck", null);
  assert.equal(
    edited(TABLED, edits),
    '[[services]]\nname = "talker"\ncommand = "ros2 run demo_nodes_cpp talker"\n',
  );
});

test("a key of a health check goes where the service writes the check: in an inline table", () => {
  const file = read(MAC);
  const talker = file.services[0];
  const [replaced] = change(
    file,
    talker,
    "healthcheck.test",
    '["LOG", "started"]',
  );
  assert.equal(
    edited(MAC, [replaced]),
    MAC.replace('["LOG", "EtherCAT connected"]', '["LOG", "started"]'),
  );
  // A key that is not there goes in as a pair; one that is there goes with its comma.
  const [added] = change(file, talker, "healthcheck.timeout", '"9s"');
  assert.equal(
    edited(MAC, [added]),
    MAC.replace('interval = "5s" }', 'interval = "5s", timeout = "9s" }'),
  );
  const [out] = change(file, talker, "healthcheck.interval", null);
  assert.equal(edited(MAC, [out]), MAC.replace(', interval = "5s"', ""));
  // The whole check is the line of the service.
  const [gone] = change(file, talker, "healthcheck", null);
  assert.equal(
    edited(MAC, [gone]),
    MAC.replace(
      'healthcheck = { test = ["LOG", "EtherCAT connected"], interval = "5s" }\n',
      "",
    ),
  );
  // A service under a table of variables still gets its line at the end of its own table.
  const listener = file.services[1];
  const [line] = change(file, listener, "healthcheck.test", '["PORT", 8765]');
  assert.equal(
    edited(MAC, [line]),
    MAC.replace(
      'requires = ["talker"]\n',
      'requires = ["talker"]\nhealthcheck.test = ["PORT", 8765]\n',
    ),
  );
});
