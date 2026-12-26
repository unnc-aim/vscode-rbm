import assert from "node:assert/strict";
import { test } from "node:test";
import { check, describe, syntaxOf } from "../../rbm/check.ts";
import { scan } from "../../toml/scan.ts";
import { DOTTED, EXAMPLE, TABLES } from "./fixtures.ts";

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
    "unknown field `nonsense`, expected one of `submodules`, `systemd`, `default`, `services`",
  );
  assert.equal(
    one(`${SERVICE}nonsense = 1\n`).message,
    "unknown field `nonsense`, expected one of `name`, `command`, `description`, `requires`, `options`, `user`, `group`, `home`, `source_scripts`, `environment`, `restart`, `restart_sec`, `start`, `stop`, `enable`",
  );
  // A table header is a key too.
  assert.equal(one("[foo]\na = 1\n").at, "foo");
  assert.deepEqual(one("[default.foo]\na = 1\n"), {
    message: many.replace("`nonsense`", "`foo`"),
    at: "foo",
    severity: "error",
  });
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
  assert.equal(value("a = nan"), "floating point `NaN`");
  assert.equal(describe(null), "map");
});
