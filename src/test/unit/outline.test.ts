import assert from "node:assert/strict";
import { test } from "node:test";
import { read } from "../../rbm/file.ts";
import { foldsOf, outlineOf } from "../../rbm/outline.ts";
import type { Outline } from "../../rbm/outline.ts";
import { scan } from "../../toml/scan.ts";
import { DOTTED, EXAMPLE, INLINE, TABLES } from "./fixtures.ts";

const names = (list: Outline[]): string[] => list.map((one) => one.name);

test("the outline of the template is its tables, their settings under them", () => {
  const top = outlineOf(read(EXAMPLE));
  assert.deepEqual(names(top), ["systemd", "default"]);
  assert.deepEqual(
    top.map((one) => one.kind),
    ["table", "table"],
  );
  assert.deepEqual(names(top[0].children), ["unit_dir", "wanted_by"]);
  assert.equal(top[0].children[0].kind, "setting");
  assert.ok(top[1].children[0].detail.includes("on-failure"));
  // The name is where the cursor goes; the span runs from the header to the end of the table.
  assert.equal(
    EXAMPLE.slice(top[0].selection.start, top[0].selection.end),
    "systemd",
  );
  assert.equal(top[0].span.start, EXAMPLE.indexOf("[systemd]"));
  assert.ok(top[0].span.end <= EXAMPLE.indexOf("[default]"));
});

test("a list of inline tables is a list of services, each with its settings", () => {
  const [list] = outlineOf(read(INLINE));
  assert.equal(list.kind, "list");
  assert.equal(list.detail, "");
  assert.deepEqual(
    list.children.map((one) => [one.name, one.kind, one.detail]),
    [
      ["talker", "service", "ros2 run demo_nodes_cpp talker"],
      ["listener", "service", "ros2 run demo_nodes_cpp listener"],
    ],
  );
  assert.deepEqual(names(list.children[0].children), [
    "name",
    "command",
    "environment",
  ]);
  const environment = list.children[0].children[2];
  assert.equal(environment.kind, "table");
  assert.deepEqual(names(environment.children), ["ROS_DOMAIN_ID"]);
  assert.equal(environment.children[0].detail, "7");
  // The selection of a service is its name.
  assert.equal(
    INLINE.slice(
      list.children[0].selection.start,
      list.children[0].selection.end,
    ),
    '"talker"',
  );
});

test("a table under another belongs to it in the outline", () => {
  const top = outlineOf(read(TABLES));
  assert.deepEqual(names(top), ["default", "a"]);
  assert.equal(top[1].kind, "service");
  // `[default.environment]` is under `[default]`, `[services.environment]` under the service.
  assert.deepEqual(names(top[0].children), ["restart", "environment"]);
  assert.deepEqual(names(top[1].children), ["name", "command", "environment"]);
  assert.deepEqual(names(top[1].children[2].children), ["A_VAR"]);
  assert.equal(
    TABLES.slice(top[1].selection.start, top[1].selection.end),
    '"a"',
  );
  // Dotted keys are settings of the table they are written in.
  const dotted = outlineOf(read(DOTTED));
  assert.deepEqual(names(dotted), ["default", "a", "b"]);
  assert.deepEqual(names(dotted[2].children), [
    "name",
    "command",
    "environment.B_VAR",
  ]);
});

test("what folds away: comments in a run, and a setting on several lines", () => {
  const text = `# one
# two
a = 1 # tail
# three
b = [
  1,
  2,
]
c = """
x
"""
`;
  assert.deepEqual(foldsOf(scan(text)), [
    { start: 0, end: 1, kind: "comment" },
    { start: 4, end: 7, kind: "value" },
    { start: 8, end: 10, kind: "value" },
  ]);
  // A comment at the end of a setting line is not a line of its own.
  assert.deepEqual(foldsOf(read(EXAMPLE).doc), [
    { start: 14, end: 17, kind: "comment" },
  ]);
});
