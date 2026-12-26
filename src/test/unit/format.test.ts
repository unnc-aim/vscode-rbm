import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../../rbm/check.ts";
import { alignEdits, type AlignOptions, type Edit } from "../../rbm/format.ts";
import { read } from "../../rbm/file.ts";
import { EXAMPLE, edited } from "./fixtures.ts";

const BOTH: AlignOptions = { align: true, alignComments: true };
const KEYS: AlignOptions = { align: true, alignComments: false };
const OFF: AlignOptions = { align: false, alignComments: false };

/** `text` formatted, as the formatter of the editor changes it. */
function formatted(text: string, options = BOTH): string {
  return edited(text, alignEdits(text, options));
}

test("the `=` of settings that stand next to each other lines up in one column", () => {
  assert.equal(
    formatted('a = 1\nlonger = 2\nname = "x"\n'),
    'a      = 1\nlonger = 2\nname   = "x"\n',
  );
  // Extra spaces around `=` are taken away, not added to.
  assert.equal(formatted("a   =   1\nlonger=2\n"), "a      = 1\nlonger = 2\n");
  // Indented settings keep their indent.
  assert.equal(
    formatted("  a = 1\n  longer = 2\n"),
    "  a      = 1\n  longer = 2\n",
  );
  // A setting on its own is left alone.
  assert.deepEqual(alignEdits("a   =   1\n", BOTH), []);
});

test("the comments at the end of those lines line up too, when asked", () => {
  // The values end at different columns: the comments go to the one past the longest.
  assert.equal(
    formatted("a = 1 # one\nlonger = 222 # two\n"),
    "a      = 1   # one\nlonger = 222 # two\n",
  );
  assert.equal(
    formatted("a = 1 # one\nlonger = 222 # two\n", KEYS),
    "a      = 1 # one\nlonger = 222 # two\n",
  );
  // A line without a comment does not count for the column: `22222` reaches further right than `333`.
  assert.equal(
    formatted("a = 1 # one\nlonger = 22222\nlongest = 333 # three\n"),
    "a       = 1   # one\nlonger  = 22222\nlongest = 333 # three\n",
  );
});

test("a blank line, a comment or a value on several lines ends the run", () => {
  const text = "a = 1\n\nlonger = 2\n# a comment\nthird = 3\nfourth = 4\n";
  assert.equal(
    formatted(text),
    "a = 1\n\nlonger = 2\n# a comment\nthird  = 3\nfourth = 4\n",
  );
  // A setting on several lines is not part of a run, and is not touched.
  const array =
    'a = 1\nsubmodules = [\n  "perception",\n]\nthird = 3\nfourth = 4\n';
  assert.equal(
    formatted(array),
    'a = 1\nsubmodules = [\n  "perception",\n]\nthird  = 3\nfourth = 4\n',
  );
});

test("nothing else moves: arrays on several lines, inline tables, comments, the order, the blank lines", () => {
  const text = `submodules = [
  "perception",
  "src/driver_ws",
]   # keeps its spacing
source_scripts = ["/opt/ros/jazzy/setup.bash", "install/setup.bash"]
next = 1
`;
  // The array on several lines ends the run before it; the two settings after it line up with each other.
  assert.equal(formatted(text), text.replace("next = 1", "next           = 1"));

  // The pairs of an inline table are not settings on lines of their own.
  const inline =
    'services = [\n  { name = "a", command = "ros2 run a a" },\n  { name = "longer-name", command = "ros2 run b b" },\n]\n';
  assert.deepEqual(alignEdits(inline, BOTH), []);

  // A string on several lines.
  assert.deepEqual(
    alignEdits('command = "ros2 launch a b \\\n  c"\nname = "x"\n', BOTH),
    [],
  );
});

test("each table is aligned on its own: a header ends the run of the table above", () => {
  const text =
    '[systemd]\nunit_dir = "/etc/systemd/system"\nwanted_by = "multi-user.target"\n\n[default]\nrestart = "on-failure"\nrestart_sec = 3\n';
  assert.equal(
    formatted(text),
    '[systemd]\nunit_dir  = "/etc/systemd/system"\nwanted_by = "multi-user.target"\n\n[default]\nrestart     = "on-failure"\nrestart_sec = 3\n',
  );
});

test("what `rbm init` writes is aligned once, and then no more", () => {
  const once = formatted(EXAMPLE);
  assert.equal(
    once,
    EXAMPLE.replace("unit_dir = ", "unit_dir  = ")
      .replace('restart = "on-failure"', 'restart        = "on-failure"')
      .replace("restart_sec = 3", "restart_sec    = 3"),
  );
  assert.deepEqual(alignEdits(once, BOTH), []);
  // The formatted file still reads the same to rbm.
  assert.deepEqual(
    check(once, "/home/rob/robot_ws").filter((f) => f.severity === "error"),
    [],
  );
  assert.deepEqual(read(once).services, read(EXAMPLE).services);
});

test("with the alignment switched off nothing changes", () => {
  assert.deepEqual(alignEdits("a = 1\nlonger = 2\n", OFF), []);
  assert.deepEqual(alignEdits("a = 1 # one\nlonger = 222 # two\n", OFF), []);
});

test("an edit says what it changes, and nothing more than needed", () => {
  const edits: Edit[] = alignEdits("a = 1\nlonger = 2\n", BOTH);
  assert.deepEqual(edits, [{ span: { start: 1, end: 2 }, text: "      " }]);
});
