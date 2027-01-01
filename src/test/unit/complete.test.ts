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

test("at the top of an empty file the six tables are offered, each as a snippet", () => {
  const offered = suggest(read(""), 0);
  assert.deepEqual(
    offered.map((one) => one.label),
    ["submodules", "systemd", "launchd", "apply", "default", "services"],
  );
  for (const one of offered) {
    assert.equal(one.kind, "setting");
    assert.ok(one.insert !== undefined && one.insert !== one.label);
  }
  assert.ok(offered[5].insert?.includes("[[services]]"));
  assert.ok(offered[1].insert?.includes("[systemd]"));
  // The section of launchd writes where the plists go; `[apply]` how long apply waits.
  assert.ok(offered[2].insert?.includes("[launchd]$0\nplist_dir"));
  assert.equal(offered[3].insert, "\n\n[apply]$0\nconfirm_sec = ${1:2}");
  assert.ok(offered[2].documentation?.includes("macOS"));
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
  const launchd = '[launchd]\nplist_dir = "/Library/LaunchDaemons"\n';
  assert.deepEqual(labels(launchd, end(launchd)), ["log_dir"]);
  assert.equal(
    suggest(read(launchd), end(launchd))[0].detail,
    "path, default `/Library/Logs/rbm`",
  );
  const apply = "[apply]\n";
  assert.deepEqual(labels(apply, end(apply)), ["confirm_sec"]);
  assert.equal(
    suggest(read(apply), end(apply))[0].detail,
    "integer, default `2`",
  );
});

test("a header offers the tables not opened yet, and none of the other manager", () => {
  // `submodules` is no table, and one that is open is not offered again.
  assert.deepEqual(labels(EXAMPLE, after(EXAMPLE, "[def")), [
    "[apply]",
    "[[services]]",
  ]);
  const systemd = '[systemd]\nunit_dir = "/x"\n';
  assert.deepEqual(labels(systemd, 2), [
    "[apply]",
    "[default]",
    "[[services]]",
  ]);
  const [first] = suggest(read(systemd), 2);
  // What is written replaces the whole header, and goes in as it is.
  assert.deepEqual(first.replace, { start: 0, end: 9 });
  assert.equal(first.insert, undefined);
  assert.equal(first.kind, "table");
  // A file is for one manager: with `[systemd]` in it, `[launchd]` is not offered, and the other way round.
  const launchd = '[launchd]\nplist_dir = "/x"\n';
  assert.deepEqual(labels(launchd, 2), [
    "[apply]",
    "[default]",
    "[[services]]",
  ]);
  // The same when the section is written with dots, among the settings of the top; the section itself is offered again, for another line of it.
  const dottedLaunchd = 'launchd.plist_dir = "/x"\n';
  assert.deepEqual(labels(dottedLaunchd, end(dottedLaunchd)), [
    "submodules",
    "launchd",
    "apply",
    "default",
    "services",
  ]);
  const dottedSystemd = 'systemd.unit_dir = "/x"\n';
  assert.deepEqual(labels(dottedSystemd, end(dottedSystemd)), [
    "submodules",
    "systemd",
    "apply",
    "default",
    "services",
  ]);
  // After the dot, the settings of the section.
  assert.deepEqual(labels(dottedLaunchd, after(dottedLaunchd, "launchd.")), [
    "plist_dir",
    "log_dir",
  ]);
});

test("the settings of a health check offer their values, durations in quotes and numbers bare", () => {
  const service = '[[services]]\nname = "a"\ncommand = "x"\n';
  const after_ = (prefix: string): number => end(prefix);
  const intervals = suggest(
    read(`${service}healthcheck.interval = `),
    after_(`${service}healthcheck.interval = `),
  );
  assert.deepEqual(
    intervals.map((one) => one.label),
    ["10s", "30s", "1m"],
  );
  assert.equal(intervals[0].insert, '"10s"');
  assert.equal(intervals[0].kind, "value");
  const table = `${service}\n[services.healthcheck]\ntest = ["PORT", 1]\n`;
  assert.deepEqual(labels(`${table}timeout = `, end(`${table}timeout = `)), [
    "5s",
    "10s",
    "30s",
  ]);
  assert.deepEqual(
    labels(`${table}start_period = `, end(`${table}start_period = `)),
    ["0s", "10s", "30s", "1m"],
  );
  // A whole number goes in bare.
  const retries = suggest(
    read(`${table}retries = `),
    end(`${table}retries = `),
  );
  assert.deepEqual(
    retries.map((one) => one.label),
    ["3", "5"],
  );
  assert.equal(retries[0].insert, "3");
  const confirm = suggest(
    read("[apply]\nconfirm_sec = "),
    end("[apply]\nconfirm_sec = "),
  );
  assert.deepEqual(
    confirm.map((one) => one.label),
    ["0", "2", "5"],
  );
  assert.equal(confirm[0].insert, "0");
});

test("a health check offers its commands by their word, then what the command takes", () => {
  const service = '[[services]]\nname = "a"\ncommand = "x"\n';
  const typed = (list: string) =>
    suggest(
      read(`${service}healthcheck.test = ${list}`),
      end(`${service}healthcheck.test = ${list}`),
    );
  const empty = typed("[");
  // Eleven commands: ROS 1 lists no actions.
  assert.deepEqual(
    empty.map((one) => one.label),
    [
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
    ],
  );
  assert.equal(empty[0].insert, '"CMD"');
  assert.equal(empty[0].kind, "value");
  assert.ok(empty.every((one) => one.detail === "a command of a health check"));
  assert.ok(empty[3].documentation?.startsWith("A port that answers"));
  // The word typed halfway is offered again, and replaced whole.
  const halfway = typed('["CM');
  assert.deepEqual(
    halfway.map((one) => one.label),
    empty.map((one) => one.label),
  );
  assert.deepEqual(
    { start: halfway[0].replace.start, end: halfway[0].replace.end },
    {
      start: end(`${service}healthcheck.test = [`),
      end: end(`${service}healthcheck.test = ["CM`),
    },
  );
  // Then one example of what the command takes: a port bare, a line in quotes.
  const port = typed('["PORT", ');
  assert.deepEqual(
    port.map((one) => [one.label, one.insert, one.detail]),
    [["8765", "8765", "a port, or HOST:PORT"]],
  );
  assert.deepEqual(
    typed('["CMD-SHELL", ').map((one) => one.insert),
    ['"curl -f http://localhost:8765/health"'],
  );
  assert.deepEqual(
    typed('["LOG", ').map((one) => one.insert),
    ['"EtherCAT connected"'],
  );
  assert.deepEqual(
    typed('["URL", ').map((one) => one.insert),
    ['"http://localhost:8765/health"'],
  );
  // A name of ROS is the user's to write.
  assert.deepEqual(typed('["ROS2-TOPIC", '), []);
  assert.deepEqual(typed('["nope", '), []);
  // The same in a table of the check; nowhere else does a `test` offer a command.
  const table = `${service}\n[services.healthcheck]\ntest = ["PORT", `;
  assert.deepEqual(
    suggest(read(table), end(table)).map((one) => one.insert),
    ["8765"],
  );
  assert.deepEqual(
    labels(`${service}description = ["`, end(`${service}description = ["`)),
    [],
  );
  // Left open above the line after it, which the scanner takes into it: the word is offered where the cursor is, before the first item.
  const open = `${service}healthcheck.test = [\nhealthcheck.interval = "5s"\n`;
  const before = end(`${service}healthcheck.test = [`);
  assert.deepEqual(
    suggest(read(open), before).map((one) => one.label),
    empty.map((one) => one.label),
  );
  // After the first item of a list that is closed, what the command takes.
  const closed = `${service}healthcheck.test = ["PORT",\nhealthcheck.interval = "5s"\n`;
  assert.deepEqual(
    suggest(read(closed), end(`${service}healthcheck.test = ["PORT",`)).map(
      (one) => one.insert,
    ),
    ["8765"],
  );
});

test("after `unit.` the keys of the `[Unit]` section are offered", () => {
  const service = '[[services]]\nname = "a"\ncommand = "x"\n';
  const prefix = `${service}unit.After = "network-online.target"\nunit.`;
  const keys = suggest(read(prefix), end(prefix));
  const names = keys.map((one) => one.label);
  assert.deepEqual(names, [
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
  ]);
  // `Description` and `Requires` are written by rbm itself, and are not offered.
  assert.equal(keys[0].kind, "variable");
  assert.equal(keys[0].detail, "a key of the `[Unit]` section");
  assert.deepEqual(keys[0].replace, { start: end(prefix), end: end(prefix) });
  // The same with a line break behind the dot, as a file ends; the empty line after it is a new key.
  const broken = read(`${prefix}\n`);
  assert.deepEqual(
    suggest(broken, end(prefix)).map((one) => one.label),
    names,
  );
  const after = suggest(broken, end(`${prefix}\n`)).map((one) => one.label);
  assert.ok(after.includes("restart") && !after.includes("Wants"));
  // Typed halfway, the word is what the completion replaces; and the same under a table of keys.
  const halfway = read(`${service}unit.Wa`);
  const [wa] = suggest(halfway, end(`${service}unit.Wa`));
  assert.deepEqual(wa.replace, {
    start: end(`${service}unit.`),
    end: end(`${service}unit.Wa`),
  });
  const table = `${service}\n[services.unit]\nBef`;
  const inTable = suggest(read(table), end(table));
  assert.deepEqual(
    inTable.map((one) => one.label),
    names,
  );
  assert.deepEqual(inTable[0].replace, {
    start: end(`${service}\n[services.unit]\n`),
    end: end(table),
  });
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
