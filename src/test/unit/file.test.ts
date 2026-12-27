import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultScopes,
  leavesOf,
  read,
  scopesOf,
  serviceLine,
  setting,
  stringsOf,
  owns,
} from "../../rbm/file.ts";
import { variablesOf } from "../../rbm/edit.ts";
import { DOTTED, EXAMPLE, INLINE, TABLES } from "./fixtures.ts";

test("what `rbm init` writes declares nothing yet: its examples are comments", () => {
  const file = read(EXAMPLE);
  assert.deepEqual(file.services, []);
  assert.equal(file.defaults?.name, "default");
  assert.equal(file.systemd?.name, "systemd");
  assert.equal(file.environmentTable, null);
  assert.equal(file.dottedEnvironment, false);
  // Every path from the top of the file: a table by its header, then its settings.
  assert.deepEqual(
    file.leaves.map((leaf) => leaf.path.join(".")),
    [
      "systemd",
      "systemd.unit_dir",
      "systemd.wanted_by",
      "default",
      "default.restart",
      "default.restart_sec",
      "default.source_scripts",
    ],
  );
  assert.ok(file.tables.has("default") && !file.tables.has("services"));
  // The commented line is a comment, not a setting.
  assert.equal(file.defaults?.entries.length, 3);
});

test("the services in a list are read before those under a header", () => {
  const file = read(INLINE);
  assert.deepEqual(
    file.services.map((one) => one.name?.value?.text),
    ["talker", "listener"],
  );
  assert.equal(file.services[0].scope.inline, true);
  assert.equal(file.services[0].scope.name, "services");
  assert.equal(file.services[0].environmentTable, null);
  // The variables of a service are under `environment`: one path for the inline table, and one for each pair.
  assert.deepEqual(
    file.services[0].leaves
      .filter((leaf) => leaf.path[0] === "environment")
      .map((leaf) => leaf.path),
    [["environment"], ["environment", "ROS_DOMAIN_ID"]],
  );
  assert.equal(owns(file.services[0], file.services[0].name), true);
  assert.equal(owns(file.services[1], file.services[0].name), false);
  // The line of a service is that of its name.
  assert.equal(serviceLine(file, file.services[0]), 1);
  assert.equal(serviceLine(file, file.services[1]), 2);
  // The list at the top of the file is what the services were read from.
  assert.equal(setting(file.leaves, "services")?.value?.items.length, 2);
  // A list of inline tables is not a list of strings: what each item says as written.
  assert.deepEqual(
    stringsOf(setting(file.leaves, "services")?.value).map((raw) =>
      raw.slice(0, 10),
    ),
    ['{ name = "', '{ name = "'],
  );
});

test("a table under `[default]`, or under the last service, is read as theirs", () => {
  const file = read(TABLES);
  assert.deepEqual(
    defaultScopes(file).map((scope) => scope.name),
    ["default", "default.environment"],
  );
  assert.equal(file.environmentTable?.name, "default.environment");
  assert.equal(file.services.length, 1);
  const service = file.services[0];
  assert.equal(service.environmentTable?.name, "services.environment");
  assert.deepEqual(
    scopesOf(service).map((scope) => scope.name),
    ["services", "services.environment"],
  );
  // The table under the service carries its own name above the settings.
  assert.deepEqual(
    service.extra[0].above.map((part) => part.name),
    ["environment"],
  );
  const variable = service.leaves.find(
    (leaf) => leaf.path.join(".") === "environment.A_VAR",
  );
  assert.ok(variable);
  assert.equal(variable.value?.text, "x");
  // A table under a service is not among the paths of the file: it is the service's.
  assert.equal(
    file.leaves.some((leaf) => leaf.path.join(".") === "environment.A_VAR"),
    false,
  );
  // The variables of `[default.environment]` are a path of two parts, with the header above them.
  assert.deepEqual(
    leavesOf(file.environmentTable!.entries, file.environmentTable!.above).map(
      (leaf) => leaf.path.join("."),
    ),
    ["environment.ROS_DOMAIN_ID", "environment.RCUTILS_COLORIZED_OUTPUT"],
  );
});

test("the variables of scopes are read wherever they write them, a table of their own included", () => {
  const file = read(TABLES);
  assert.deepEqual(
    [...variablesOf(defaultScopes(file))],
    [
      ["ROS_DOMAIN_ID", "0"],
      ["RCUTILS_COLORIZED_OUTPUT", "1"],
    ],
  );
  assert.deepEqual(
    [...variablesOf(scopesOf(file.services[0]))],
    [["A_VAR", "x"]],
  );
  // An inline table and a dotted line read the same.
  assert.deepEqual(
    [...variablesOf([read(INLINE).services[0].scope])],
    [["ROS_DOMAIN_ID", "7"]],
  );
  assert.deepEqual(
    [...variablesOf([read(DOTTED).services[1].scope])],
    [["B_VAR", "y"]],
  );
});

test("variables on dotted lines are known wherever they are written", () => {
  const file = read(DOTTED);
  assert.equal(file.dottedEnvironment, true);
  assert.equal(file.environmentTable, null);
  assert.deepEqual(
    file.services.map((one) => one.name?.value?.text),
    ["a", "b"],
  );
  assert.equal(serviceLine(file, file.services[1]), 8);
  // A dotted key is one setting, read as a path of two parts.
  assert.deepEqual(
    file.services[1].leaves.map((leaf) => leaf.path.join(".")),
    ["name", "command", "environment.B_VAR"],
  );
});

test("a service without a name is a service still, and its line is that of its header", () => {
  const file = read('[[services]]\ncommand = "ros2 run a a"\n');
  assert.equal(file.services.length, 1);
  assert.equal(file.services[0].name, null);
  assert.equal(serviceLine(file, file.services[0]), 0);
});
