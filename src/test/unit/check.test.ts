import assert from "node:assert/strict";
import { test } from "node:test";
import { check, describe, syntaxOf } from "../../rbm/check.ts";
import { scan } from "../../toml/scan.ts";
import { CHECKED, DOTTED, EXAMPLE, MAC, TABLES } from "./fixtures.ts";

const HOME = "/home/rob/robot_ws";
const SERVICE = '[[services]]\nname = "a"\ncommand = "x"\n';

/** What is wrong with a file, said in its words only. */
function wrong(text: string): string[] {
  return check(text, HOME).map((one) => one.message);
}

/** The one thing wrong with a file: its message, and what it points at. */
function one(text: string): { message: string; at: string; severity: string } {
  const findings = check(text, HOME);
  assert.equal(
    findings.length,
    1,
    JSON.stringify(findings.map((f) => f.message)),
  );
  const [finding] = findings;
  return {
    message: finding.message,
    at: text.slice(finding.span.start, finding.span.end),
    severity: finding.severity,
  };
}

test("a setting no table takes is refused by name, with what the table takes", () => {
  assert.deepEqual(one("[systemd]\nnonsense = 1\n"), {
    message: "unknown field `nonsense`, expected `unit_dir` or `wanted_by`",
    at: "nonsense",
    severity: "error",
  });
  const many =
    "unknown field `nonsense`, expected one of `user`, `group`, `home`, `shell`, `restart`, `restart_sec`, `source_scripts`, `environment`";
  assert.equal(one("[default]\nnonsense = 1\n").message, many);
  // The same through a dotted key.
  assert.equal(one("default.nonsense = 1\n").message, many);
  assert.equal(
    one("nonsense = 1\n").message,
    "unknown field `nonsense`, expected one of `submodules`, `systemd`, `launchd`, `apply`, `default`, `services`",
  );
  assert.deepEqual(one("[launchd]\nnonsense = 1\n"), {
    message: "unknown field `nonsense`, expected `plist_dir` or `log_dir`",
    at: "nonsense",
    severity: "error",
  });
  assert.equal(
    one("[apply]\nnonsense = 1\n").message,
    "unknown field `nonsense`, expected `confirm_sec`",
  );
  assert.equal(
    one(`${SERVICE}nonsense = 1\n`).message,
    "unknown field `nonsense`, expected one of `name`, `command`, `description`, `requires`, `options`, `unit`, `user`, `group`, `home`, `source_scripts`, `environment`, `restart`, `restart_sec`, `start`, `stop`, `enable`, `healthcheck`",
  );
  // A table header is a key too.
  assert.equal(one("[foo]\na = 1\n").at, "foo");
  assert.deepEqual(one("[default.foo]\na = 1\n"), {
    message: many.replace("`nonsense`", "`foo`"),
    at: "foo",
    severity: "error",
  });
});

test("`[launchd]` and `[apply]` take their settings, and a whole number is bounded", () => {
  assert.deepEqual(one("[launchd]\nplist_dir = 1\n"), {
    message: "invalid type: integer `1`, expected path string",
    at: "1",
    severity: "error",
  });
  assert.equal(
    one('launchd.log_dir = "/x"\nlaunchd.nonsense = 1\n').at,
    "nonsense",
  );
  assert.equal(
    one("launchd = 1\n").message,
    "invalid type: integer `1`, expected struct Launchd",
  );
  assert.equal(
    one("apply = 1\n").message,
    "invalid type: integer `1`, expected struct Apply",
  );
  // A whole number is a `u32` first, and inside what rbm bounds it to.
  assert.deepEqual(one("[apply]\nconfirm_sec = 601\n"), {
    message: "`confirm_sec` is 601, and at most 600",
    at: "601",
    severity: "error",
  });
  assert.deepEqual(one("apply.confirm_sec = 601\n"), {
    message: "`confirm_sec` is 601, and at most 600",
    at: "601",
    severity: "error",
  });
  assert.equal(
    one("[apply]\nconfirm_sec = -1\n").message,
    "invalid value: integer `-1`, expected u32",
  );
  assert.equal(
    one("[apply]\nconfirm_sec = 4294967296\n").message,
    "invalid value: integer `4294967296`, expected u32",
  );
  assert.equal(
    one('[apply]\nconfirm_sec = "2"\n').message,
    'invalid type: string "2", expected u32',
  );
  assert.equal(
    one("[apply]\nconfirm_sec = 1.5\n").message,
    "invalid type: floating point `1.5`, expected u32",
  );
  assert.deepEqual(wrong("[apply]\nconfirm_sec = 0\n"), []);
  assert.deepEqual(wrong("[apply]\nconfirm_sec = 600\n"), []);
});

test("a file is for one manager: `[systemd]` and `[launchd]` are not both said", () => {
  const both =
    "the file has a `[systemd]` section and a `[launchd]` one: it is for one manager";
  assert.deepEqual(
    one('[systemd]\nunit_dir = "/x"\n\n[launchd]\nplist_dir = "/y"\n'),
    {
      message: both,
      at: "launchd",
      severity: "error",
    },
  );
  assert.equal(
    one('systemd.unit_dir = "/x"\nlaunchd.plist_dir = "/y"\n').at,
    "launchd",
  );
  assert.equal(
    one('systemd = { unit_dir = "/x" }\nlaunchd = { plist_dir = "/y" }\n').at,
    "launchd",
  );
  // A section with nothing in it says nothing.
  assert.deepEqual(wrong("[systemd]\n\n[launchd]\n"), []);
  assert.deepEqual(wrong("systemd = {}\nlaunchd = {}\n"), []);
});

test("a health check says one command by its word, then what it takes", () => {
  const test = (list: string) => one(`${SERVICE}healthcheck.test = ${list}\n`);
  const takes =
    '`test` takes a list of words, as `["CMD", "curl", "-f", "http://localhost"]`';
  // Not a list, an empty one, or one of other things than words.
  assert.equal(test('"CMD"').message, takes);
  assert.equal(test("[]").message, takes);
  assert.deepEqual(test('["CMD", true]'), {
    message: takes,
    at: "true",
    severity: "error",
  });
  assert.equal(test('["CMD", 8765.5]').at, "8765.5");
  assert.equal(test("[1979-05-27]").message, takes);
  // The word is in capitals, and one of the commands.
  const unknown =
    "unknown command `cmd`, expected one of `CMD`, `CMD-SHELL`, `LOG`, `PORT`, `URL`, `ROS1-NODE`, `ROS1-TOPIC`, `ROS1-SERVICE`, `ROS2-NODE`, `ROS2-TOPIC`, `ROS2-SERVICE`, `ROS2-ACTION`";
  assert.deepEqual(test('["cmd", "x"]'), {
    message: unknown,
    at: '"cmd"',
    severity: "error",
  });
  assert.equal(
    test('["LOG-UNHEALTHY", "x"]').message,
    unknown.replace("`cmd`", "`LOG-UNHEALTHY`"),
  );
  // What each command takes, said with the command, or with what is wrong.
  assert.equal(
    test('["CMD"]').message,
    '`CMD` takes a program and its arguments, as `["CMD", "curl", "-f", "http://localhost"]`',
  );
  assert.deepEqual(test('["CMD", "true", "&&", "x"]'), {
    message:
      "`&&` joins commands in a `CMD-SHELL` line; `test` takes one command",
    at: '"&&"',
    severity: "error",
  });
  assert.equal(
    test('["CMD-SHELL", "a", "b"]').message,
    '`CMD-SHELL` takes one line, as `["CMD-SHELL", "curl -f http://localhost"]`',
  );
  assert.deepEqual(test('["CMD-SHELL", " "]'), {
    message: "`CMD-SHELL` names nothing",
    at: '" "',
    severity: "error",
  });
  assert.equal(
    test('["LOG", "a", "b"]').message,
    '`LOG` takes one line, as `["LOG", "EtherCAT connected"]`',
  );
  assert.deepEqual(test('["LOG"]').at, '"LOG"');
  assert.deepEqual(test('["PORT", 1, 2]'), {
    message: '`PORT` takes one port, as `["PORT", 8765]`',
    at: '"PORT"',
    severity: "error",
  });
  // A port: a number for this machine, or HOST:PORT.
  for (const port of ["0", "65536", "-1"])
    assert.deepEqual(test(`["PORT", ${port}]`), {
      message: "a port is from 1 to 65535",
      at: port,
      severity: "error",
    });
  assert.equal(test('["PORT", "0"]').message, "`0` is no port");
  assert.equal(test('["PORT", "x"]').message, "`x` is no port");
  assert.equal(test('["PORT", "host:x"]').message, "`host:x` is no port");
  assert.deepEqual(test('["PORT", ":9000"]'), {
    message: "`:9000` names no host: HOST:PORT",
    at: '":9000"',
    severity: "error",
  });
  assert.equal(
    test('["URL", "https://localhost/"]').message,
    "an https address is checked with a `CMD` check and curl",
  );
  assert.deepEqual(test('["URL", "ftp://localhost/"]'), {
    message: "`URL` takes an http address, as `http://localhost:8765/`",
    at: '"ftp://localhost/"',
    severity: "error",
  });
  assert.equal(
    test('["URL", "http://a", "http://b"]').message,
    '`URL` takes one address, as `["URL", "http://localhost:8765/"]`',
  );
  // A ROS 1 action is no command: ROS 1 lists no actions.
  assert.deepEqual(test('["ROS1-ACTION", "/navigate"]'), {
    message: "`ROS1-ACTION` is no command: ROS 1 lists no actions",
    at: '"ROS1-ACTION"',
    severity: "error",
  });
  assert.equal(
    test('["ROS2-TOPIC", "/a", "/b"]').message,
    '`ROS2-TOPIC` takes a name, as `["ROS2-TOPIC", "/joint_states"]`',
  );
  // What rbm takes is not refused.
  for (const fine of [
    '["CMD", ""]',
    '["CMD-SHELL", "curl -sf http://localhost:8765/health && ros2 topic echo -n1 /joint_states"]',
    '["PORT", 8765]',
    '["PORT", "chassis.local:9000"]',
    '["URL", "http://localhost:8765/health"]',
    '["ROS1-NODE", "driver_node"]',
    '["ROS2-TOPIC", "/joint_states"]',
    '["ROS2-ACTION", "/navigate"]',
  ])
    assert.deepEqual(wrong(`${SERVICE}healthcheck.test = ${fine}\n`), [], fine);
});

test("the durations and the retries of a health check, as rbm reads them", () => {
  const check = (lines: string) =>
    one(`${SERVICE}healthcheck.test = ["PORT", 1]\n${lines}`);
  // A duration: seconds with their unit, at most a day; `interval` and `timeout` at least a second.
  assert.deepEqual(check('healthcheck.interval = "x"\n'), {
    message:
      "`interval` is `x`, and a duration is `30s`, `5m`, `1m30s` or `2h`",
    at: '"x"',
    severity: "error",
  });
  assert.equal(
    check('healthcheck.timeout = "500ms"\n').message,
    "`timeout` is `500ms`, and a duration is `30s`, `5m`, `1m30s` or `2h`",
  );
  assert.equal(
    check('healthcheck.interval = "0s"\n').message,
    "`interval` is `0s`, and at least `1s`",
  );
  assert.equal(
    check('healthcheck.interval = "25h"\n').message,
    "`interval` is `25h`, and at most `24h`",
  );
  assert.equal(
    check("healthcheck.interval = 10\n").message,
    "invalid type: integer `10`, expected a duration, as `30s`, `5m`, `1m30s` or `2h`",
  );
  // Retries: a whole number, at least one.
  assert.deepEqual(check("healthcheck.retries = 0\n"), {
    message: "`retries` is 0, and at least 1",
    at: "0",
    severity: "error",
  });
  assert.equal(
    check('healthcheck.retries = "3"\n').message,
    'invalid type: string "3", expected u32',
  );
  assert.equal(
    check("healthcheck.retries = 4294967296\n").message,
    "invalid value: integer `4294967296`, expected u32",
  );
  // What rbm takes is not refused: the start period may be nothing.
  for (const fine of [
    'healthcheck.start_period = "1m30s"\nhealthcheck.retries = 1\n',
    'healthcheck.start_period = ""\n',
    'healthcheck.interval = "24h"\n',
    "healthcheck.retries = 4294967295\n",
  ])
    assert.deepEqual(
      wrong(`${SERVICE}healthcheck.test = ["PORT", 1]\n${fine}`),
      [],
      fine,
    );
});

test("a health check names a `test`, and nothing else than its keys", () => {
  const noTest = "`[services.healthcheck]` names no `test`";
  // Written with dots, as an inline table, or as a table of its own.
  assert.deepEqual(one(`${SERVICE}healthcheck.interval = "5s"\n`), {
    message: noTest,
    at: "healthcheck",
    severity: "error",
  });
  assert.equal(
    one(`${SERVICE}healthcheck = { interval = "5s" }\n`).at,
    "healthcheck",
  );
  assert.equal(one(`${SERVICE}healthcheck = {}\n`).at, "healthcheck");
  assert.equal(
    one(`${SERVICE}\n[services.healthcheck]\ninterval = "5s"\n`).at,
    "healthcheck",
  );
  // Not a table.
  assert.equal(
    one(`${SERVICE}healthcheck = 1\n`).message,
    "invalid type: integer `1`, expected a table of a health check",
  );
  // A key that is not one of the check; rbm stops at the first, the file has them all said.
  const unknown =
    "unknown field `wait`, expected one of `test`, `interval`, `timeout`, `retries`, `start_period`";
  assert.equal(
    one(`${SERVICE}healthcheck.test = ["PORT", 1]\nhealthcheck.wait = "5s"\n`)
      .message,
    unknown,
  );
  assert.deepEqual(
    wrong(`${SERVICE}healthcheck.wait = 1\nhealthcheck.nonsense = 2\n`),
    [noTest, unknown, unknown.replace("`wait`", "`nonsense`")],
  );
});

test("keys of the `[Unit]` section are systemd's, and none of those rbm writes", () => {
  const key = (line: string) => one(`${SERVICE}${line}\n`);
  assert.equal(
    key('unit.Description = "x"').message,
    "`unit.Description` is written by rbm itself",
  );
  assert.equal(
    key('unit.Requires = "x"').message,
    "`unit.Requires` is written by rbm itself",
  );
  assert.deepEqual(key('unit.after = "x"'), {
    message: "`after` is not the name of a key of the `[Unit]` section",
    at: "after",
    severity: "error",
  });
  assert.equal(
    key('unit."After-x" = "x"').message,
    "`After-x` is not the name of a key of the `[Unit]` section",
  );
  assert.equal(
    key("unit = 1").message,
    "invalid type: integer `1`, expected a map",
  );
  // A line, and not empty; or a list of lines.
  assert.equal(
    key('unit.After = ""').message,
    "a: `unit.After` must not be empty",
  );
  assert.equal(
    key('unit.After = ["a", " "]').message,
    "a: `unit.After` must not be empty",
  );
  assert.equal(
    key("unit.After = []").message,
    "a: `unit.After` must not be empty",
  );
  assert.equal(
    key('unit.After = """a\nb"""').message,
    "a: the value of `unit.After` must fit on one line",
  );
  assert.equal(
    key("unit.After = 1").message,
    "invalid type: integer `1`, expected a string or an array of strings",
  );
  assert.equal(
    key("unit.After = [1]").message,
    "invalid type: integer `1`, expected a string",
  );
  // What rbm takes is not refused, however the keys are written.
  for (const fine of [
    'unit.After = "talker.service"\nunit.Wants = ["b.service", "c.service"]',
    'unit = { After = "b.service" }',
    '\n[services.unit]\nAfter = "b.service"\n',
  ])
    assert.deepEqual(wrong(`${SERVICE}${fine}\n`), [], fine);
});

test("a file for launchd refuses what is systemd's, wherever the file says it", () => {
  const launchd = '[launchd]\nplist_dir = "/Library/LaunchDaemons"\n';
  const withLaunchd = (lines: string) =>
    one(`${launchd}\n${SERVICE}${lines}\n`);
  assert.equal(
    withLaunchd("options.Nice = -10").message,
    "a: `options` are settings of systemd; launchd has none, `Nice` included",
  );
  assert.equal(
    withLaunchd('unit.After = "b.service"').message,
    "a: `unit.After` is a key of systemd's `[Unit]` section; launchd has none",
  );
  assert.equal(
    withLaunchd('restart = "on-abort"').message,
    'a: `restart = "on-abort"` is a policy of systemd; under launchd it is always, on-failure or never',
  );
  assert.equal(
    withLaunchd('restart_sec = "5s"').message,
    'a: `restart_sec = "5s"` is a time of systemd; under launchd it is a number of seconds',
  );
  // The seconds of `[default]` count for a service that says none of its own.
  assert.equal(
    one(`${launchd}\n[default]\nrestart_sec = "5s"\n\n${SERVICE}`).message,
    'a: `restart_sec = "5s"` is a time of systemd; under launchd it is a number of seconds',
  );
  // What launchd takes is not refused, the policies it knows included, and no warning of systemd goes with them.
  assert.deepEqual(
    wrong(`${launchd}\n${SERVICE}restart = "never"\nrestart_sec = 3\n`),
    [],
  );
  assert.deepEqual(
    wrong(`${launchd}\n${SERVICE}restart = "no"\nrestart_sec = "3"\n`),
    [],
  );
  // Where the file names no manager, the machine decides: on macOS such a file is for launchd.
  const forMac = (text: string) => check(text, HOME, "launchd");
  assert.deepEqual(forMac(`${SERVICE}options.Nice = -10\n`), [
    {
      span: {
        start: SERVICE.length + "options.".length,
        end: SERVICE.length + "options.Nice".length,
      },
      message:
        "a: `options` are settings of systemd; launchd has none, `Nice` included",
      severity: "error",
    },
  ]);
  assert.deepEqual(forMac(`${SERVICE}restart = "never"\n`), []);
  // A `--` in the path of the file cannot be held by the note rbm writes into a plist.
  assert.deepEqual(check("", "/home/rob/robot--ws", "launchd"), [
    {
      span: { start: 0, end: 0 },
      message:
        "/home/rob/robot--ws/rbm.toml has `--` in its path, which the note rbm writes into a plist cannot hold",
      severity: "error",
    },
  ]);
});

test("a setting of the wrong kind is refused with what it is and what it should be", () => {
  assert.deepEqual(one("[default]\nrestart = 3\n"), {
    message: "invalid type: integer `3`, expected a string",
    at: "3",
    severity: "error",
  });
  // The number as it reads, not as it is written.
  assert.equal(
    one("[default]\nrestart = 0x10\n").message,
    "invalid type: integer `16`, expected a string",
  );
  assert.equal(
    one("[default]\nrestart = 1.5\n").message,
    "invalid type: floating point `1.5`, expected a string",
  );
  assert.equal(
    one(`${SERVICE}enable = "yes"\n`).message,
    'invalid type: string "yes", expected a boolean',
  );
  assert.equal(
    one("[default]\nshell = 1\n").message,
    "invalid type: integer `1`, expected path string",
  );
  assert.equal(
    one("[default]\nenvironment.KEY = [1]\n").message,
    "invalid type: sequence, expected a string, an integer or a boolean",
  );
  assert.equal(
    one("[default]\nenvironment = 1\n").message,
    "invalid type: integer `1`, expected a map",
  );
  assert.equal(
    one(`${SERVICE}options = 1\n`).message,
    "invalid type: integer `1`, expected a map",
  );
  assert.equal(
    one("submodules = [1]\n").message,
    "invalid type: integer `1`, expected path string",
  );
  // rbm stops at the first; what the number is taken for is said too.
  assert.deepEqual(
    wrong(`${SERVICE}requires = [1]
`),
    [
      "invalid type: integer `1`, expected a string",
      "a.service requires 1, which is not defined",
    ],
  );
  assert.equal(
    one(`${SERVICE}requires = "a"\n`).message,
    'invalid type: string "a", expected a sequence',
  );
  // What stands in an environment takes a variable each.
  assert.equal(
    one("[default]\nenvironment.KEY = { a = 1 }\n").message,
    "invalid type: map, expected a string, an integer or a boolean",
  );
  assert.equal(one(`${SERVICE}options.Nice.More = 1\n`).at, "Nice");
});

test("`services` is a list of tables, and nothing else", () => {
  assert.deepEqual(one("services = [1]\n"), {
    message: "invalid type: integer `1`, expected struct Service",
    at: "1",
    severity: "error",
  });
  assert.deepEqual(one('[services]\nname = "a"\n'), {
    message: "invalid type: map, expected a sequence",
    at: "[services]",
    severity: "error",
  });
  // Through a dotted key the refusal points at the key.
  assert.equal(one('services.name = "a"\n').at, "services");
});

test("a policy is `auto` or `manual`, and a table never makes one", () => {
  assert.deepEqual(one(`${SERVICE}start = "maybe"\n`), {
    message: "unknown variant `maybe`, expected `auto` or `manual`",
    at: '"maybe"',
    severity: "error",
  });
  assert.equal(one(`${SERVICE}start = 1\n`).message, "wanted string or table");
  assert.deepEqual(one(`${SERVICE}start = {}\n`), {
    message: "wanted exactly 1 element, found 0 elements",
    at: "{}",
    severity: "error",
  });
  assert.deepEqual(one(`${SERVICE}start = { foo = 1 }\n`), {
    message: "unknown variant `foo`, expected `auto` or `manual`",
    at: "foo",
    severity: "error",
  });
  assert.deepEqual(one(`${SERVICE}start = { manual = 1 }\n`), {
    message: "expected table, found integer",
    at: "1",
    severity: "error",
  });
  // The same written with a dotted key.
  assert.deepEqual(one(`${SERVICE}start.auto = 1\n`), {
    message: "expected table, found integer",
    at: "1",
    severity: "error",
  });
  assert.equal(
    one(`${SERVICE}start = { auto = 1, manual = 2 }\n`).message,
    "wanted exactly 1 element, more than 1 element",
  );
});

test("a service without a name or a command is refused at its header", () => {
  assert.deepEqual(one('[[services]]\ncommand = "x"\n'), {
    message: "missing field `name`",
    at: "[[services]]",
    severity: "error",
  });
  assert.equal(
    one('[[services]]\nname = "a"\n').message,
    "missing field `command`",
  );
});

test("the name of a service is a name for a unit", () => {
  const notAName =
    "`-a` is not a unit name: letters, digits, ., _, @ and -, not starting with a symbol";
  assert.equal(
    one('[[services]]\nname = "-a"\ncommand = "x"\n').message,
    notAName,
  );
  assert.equal(
    one('[[services]]\nname = ""\ncommand = "x"\n').message,
    notAName.replace("`-a`", "``"),
  );
  assert.equal(
    one('[[services]]\nname = "a.socket"\ncommand = "x"\n').message,
    "a.socket is not a service unit",
  );
  // A name with `@` is one, as systemd takes instance units.
  assert.deepEqual(wrong('[[services]]\nname = "a@b"\ncommand = "x"\n'), []);
});

test("what a service says of itself has its rules, each said with the service's name", () => {
  assert.equal(
    one('[[services]]\nname = "a"\ncommand = ""\n').message,
    "a: command must not be empty",
  );
  assert.equal(
    one('[[services]]\nname = "a"\ncommand = "  "\n').message,
    "a: command must not be empty",
  );
  assert.equal(
    one(`${SERVICE}description = """\none\ntwo\n"""\n`).message,
    "a: description must fit on one line",
  );
  assert.equal(
    one(`${SERVICE}options.Nice = """\n1\n2\n"""\n`).message,
    "a: the value of `Nice` must fit on one line",
  );
  assert.equal(
    one(`${SERVICE}options."1x" = 1\n`).message,
    "1x is not the name of a setting",
  );
  assert.equal(
    one(`${SERVICE}source_scripts = [""]\n`).message,
    "a: source scripts must not be empty",
  );
  assert.equal(
    one('[default]\nsource_scripts = [""]\n').message,
    "source scripts must not be empty",
  );
  assert.equal(
    one('[default]\nenvironment."1x" = 1\n').message,
    "1x is not a variable name",
  );
  assert.equal(
    one(`${SERVICE}environment."1x" = 1\n`).message,
    "1x is not a variable name",
  );
});

test("a service requires services of its file, and not itself", () => {
  assert.equal(
    one(`${SERVICE}requires = ["nope"]\n`).message,
    "a.service requires nope, which is not defined",
  );
  assert.equal(
    one(`${SERVICE}requires = ["a"]\n`).message,
    "a.service cannot require itself",
  );
  assert.equal(
    one(`${SERVICE}requires = ["a.service"]\n`).message,
    "a.service cannot require itself",
  );
  // By its unit name, as the file may write it.
  assert.deepEqual(
    wrong(
      `${SERVICE}requires = ["b.service"]\n\n[[services]]\nname = "b"\ncommand = "y"\n`,
    ),
    [],
  );
  assert.equal(
    one(
      '[[services]]\nname = "a"\ncommand = "x"\n\n[[services]]\nname = "a.service"\ncommand = "y"\n',
    ).message,
    "a.service is defined twice",
  );
});

test("a submodule is a directory below the file", () => {
  for (const path of ["../x", "/x", "a/../b"]) {
    assert.deepEqual(one(`submodules = ["${path}"]\n`), {
      message: `submodule \`${path}\` is not a directory below ${HOME}`,
      at: `"${path}"`,
      severity: "error",
    });
  }
  // A leading `./` is harmless.
  assert.deepEqual(wrong('submodules = ["./src/a"]\n'), []);
});

test("a key twice, or a value a dotted key reaches into, is a duplicate", () => {
  assert.deepEqual(one('[default]\nrestart = "no"\nrestart = "no"\n'), {
    message: "duplicate key",
    at: "restart",
    severity: "error",
  });
  // The second one is pointed at, by the part that is written again.
  const dotted = 'default.restart = "no"\ndefault.restart = "yes"\n';
  assert.equal(one(dotted).at, "restart");
  assert.equal(
    check(dotted, HOME)[0].span.start,
    dotted.lastIndexOf("restart"),
  );
  assert.deepEqual(
    one('[default]\nrestart = "no"\n\n[default]\nrestart_sec = 1\n'),
    {
      message: "duplicate key",
      at: "default",
      severity: "error",
    },
  );
  // A header over a key: `[[services]]` under `services = […]`.
  const list =
    'services = [{ name = "a", command = "x" }]\n\n[[services]]\nname = "b"\ncommand = "y"\n';
  assert.equal(one(list).at, "services");
  assert.equal(
    check(list, HOME)[0].span.start,
    list.indexOf("[[services]]") + 2,
  );
  assert.equal(
    one('default.restart = "no"\n\n[default]\nrestart_sec = 1\n').at,
    "default",
  );
  // A key over a header under its table.
  assert.equal(
    one('[default.environment]\nA = "1"\n\n[default]\nenvironment = {}\n').at,
    "environment",
  );
  assert.equal(
    one('[default]\nenvironment = { a = "1" }\nenvironment.b = "2"\n').message,
    "cannot extend value of type inline table with a dotted key",
  );
  assert.deepEqual(one('[default]\nuser = "u"\nuser.x = 1\n'), {
    message: "cannot extend value of type string with a dotted key",
    at: "user",
    severity: "error",
  });
  assert.equal(
    one('submodules = ["a"]\nsubmodules.x = 1\n').message,
    "cannot extend value of type array with a dotted key",
  );
  // Inside an inline table too.
  assert.equal(
    check('[default]\nenvironment = { a = "1", a = "2" }\n', HOME)[0].span
      .start,
    '[default]\nenvironment = { a = "1", '.length,
  );
});

test("what systemd takes, and rbm leaves, is a warning and no refusal", () => {
  const odd = one(`${SERVICE}restart = "sometimes"\n`);
  assert.equal(odd.severity, "warning");
  assert.ok(odd.message.startsWith("systemd takes one of `no`, `always`"));
  assert.ok(odd.message.endsWith("for `Restart=`"));
  assert.equal(odd.at, '"sometimes"');
  // A variable takes a string too, whatever it says.
  assert.deepEqual(wrong('[default]\nrestart_sec = "x"\n'), []);
});

test("everything wrong is said at once, where rbm stops at the first", () => {
  const text = "[default]\nnonsense = 1\nrestart = 3\n";
  assert.deepEqual(wrong(text), [
    "unknown field `nonsense`, expected one of `user`, `group`, `home`, `shell`, `restart`, `restart_sec`, `source_scripts`, `environment`",
    "invalid type: integer `3`, expected a string",
  ]);
  assert.deepEqual(
    check(text, HOME).map((one) => one.span.start),
    [text.indexOf("nonsense"), text.indexOf("3")],
  );
});

test("a mistake of TOML itself is one finding, and nothing more", () => {
  const text = '[default\nrestart = "no"\n';
  const findings = check(text, HOME);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "error");
  // rbm says "unclosed table" at the end of the header's line; the parser reads on over it.
  assert.equal(findings[0].message, "unclosed table, expected `]`");
  assert.equal(text.slice(findings[0].span.start, findings[0].span.end), "t");
  assert.ok(syntaxOf("a = = 1\n") !== null);
  assert.equal(syntaxOf('a = "x" # fine\n'), null);
});

test("what rbm accepts is not refused", () => {
  for (const fine of [
    EXAMPLE,
    DOTTED,
    TABLES,
    // A check, keys of the `[Unit]` section, `[apply]`; a file for launchd with its check as an inline table.
    CHECKED,
    MAC,
    "",
    '[systemd]\nunit_dir = "/x"\n',
    'systemd.unit_dir = "/x"\n',
    'default.environment.a = "b"\n',
    "[default]\nrestart_sec = true\n",
    '﻿[default]\nrestart = "no"\n',
    '[default]\r\nrestart = "no"\r\n',
  ])
    assert.deepEqual(wrong(fine), [], fine);
});

test("what a value is, as the reader of rbm names it", () => {
  const value = (text: string) =>
    describe(scan(text).tables[0].entries[0].value);
  assert.equal(value('a = "x\\ny"'), 'string "x\\ny"');
  assert.equal(value("a = true"), "boolean `true`");
  assert.equal(value("a = 1979-05-27"), "map");
  assert.equal(value("a = [1]"), "sequence");
  assert.equal(value("a = {}"), "map");
  assert.equal(value("a = 1_000"), "integer `1000`");
  assert.equal(value("a = 0o17"), "integer `15`");
  assert.equal(value("a = 0b101"), "integer `5`");
  // A number keeps its sign, and loses its plus.
  assert.equal(value("a = -1"), "integer `-1`");
  assert.equal(value("a = +3"), "integer `3`");
  assert.equal(value("a = nan"), "floating point `NaN`");
  assert.equal(describe(null), "map");
});
