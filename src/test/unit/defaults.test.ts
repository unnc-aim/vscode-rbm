import assert from "node:assert/strict";
import { test } from "node:test";
import {
  argvOf,
  offered,
  type Option,
  refusalOf,
  setNow,
  typedOf,
} from "../../rbm/defaults.ts";

const byFlag = (tool: "colcon" | "catkin", flag: string): Option =>
  offered(tool, new Map()).find((one) => one.flag === flag)!;

/** What `rbm set colcon` prints without a flag. */
const SAID = [
  "/home/robert/.colcon/defaults.yaml",
  "  --symlink-install",
  "  --parallel-workers 4",
  "  --event-handlers console_direct+ console_cohesion-",
  "  --cmake-args -DA=1 '-DB=2 3'",
  "  --option cmake-clean-cache on",
  "  --option packages-select a b",
].join("\n");

test("what is set is read as it would be typed, a switch alone, another option by its name", () => {
  const now = setNow(SAID);
  assert.equal(now.size, 6);
  assert.equal(now.get("--symlink-install"), "");
  assert.equal(now.get("--parallel-workers"), "4");
  assert.equal(
    now.get("--event-handlers"),
    "console_direct+ console_cohesion-",
  );
  assert.equal(now.get("--cmake-args"), "-DA=1 '-DB=2 3'");
  assert.equal(now.get("--option cmake-clean-cache"), "on");
  assert.equal(now.get("--option packages-select"), "a b");
  // The path, a file with nothing in it and a refusal say nothing of any option.
  assert.equal(setNow("/etc/colcon/defaults.yaml").size, 0);
  assert.equal(
    setNow("no defaults for colcon build in /root/.colcon/defaults.yaml").size,
    0,
  );
});

test("the list offers the eight flags of a tool, the other options set, then --option for one more", () => {
  const empty = offered("colcon", new Map());
  assert.deepEqual(
    empty.map((one) => one.flag),
    [
      "--symlink-install",
      "--merge-install",
      "--continue-on-error",
      "--executor",
      "--parallel-workers",
      "--event-handlers",
      "--cmake-args",
      "--cmake-target",
      "--option",
    ],
  );
  const list = offered("colcon", setNow(SAID));
  assert.deepEqual(
    list.slice(8).map((one) => one.label),
    [
      "$(tools) --option cmake-clean-cache",
      "$(tools) --option packages-select",
      "$(add) --option NAME VALUE",
    ],
  );
  assert.equal(list[8].description, "on");
  assert.equal(list[9].description, "a b");
  assert.deepEqual(
    offered("catkin", new Map()).map((one) => one.flag),
    [
      "--install",
      "--isolate-install",
      "--jobs",
      "--buildlist",
      "--skiplist",
      "--cmake-args",
      "--make-args",
      "--catkin-make-args",
      "--option",
    ],
  );
});

test("what goes to rbm: a switch on or off, a number, a line in one word, handlers and packages one a word", () => {
  assert.deepEqual(argvOf(byFlag("colcon", "--symlink-install"), "on"), [
    "--symlink-install",
    "on",
  ]);
  assert.deepEqual(argvOf(byFlag("colcon", "--symlink-install"), "off"), [
    "--symlink-install",
    "off",
  ]);
  assert.deepEqual(argvOf(byFlag("colcon", "--executor"), "sequential"), [
    "--executor",
    "sequential",
  ]);
  assert.deepEqual(argvOf(byFlag("colcon", "--parallel-workers"), " 8 "), [
    "--parallel-workers",
    "8",
  ]);
  // Nothing typed takes the option out.
  assert.deepEqual(argvOf(byFlag("colcon", "--parallel-workers"), ""), [
    "--parallel-workers",
    "off",
  ]);
  // A line stays one word to rbm, which splits it as a shell would.
  assert.deepEqual(argvOf(byFlag("colcon", "--cmake-args"), "-DA=1 -DB=2"), [
    "--cmake-args",
    "-DA=1 -DB=2",
  ]);
  assert.deepEqual(argvOf(byFlag("colcon", "--cmake-target"), "install"), [
    "--cmake-target",
    "install",
  ]);
  // Handlers and packages are a word each on the command line.
  assert.deepEqual(
    argvOf(
      byFlag("colcon", "--event-handlers"),
      "console_direct+ console_cohesion-",
    ),
    ["--event-handlers", "console_direct+", "console_cohesion-"],
  );
  assert.deepEqual(argvOf(byFlag("colcon", "--event-handlers"), ""), [
    "--event-handlers",
    "off",
  ]);
  assert.deepEqual(argvOf(byFlag("catkin", "--buildlist"), "demo other"), [
    "--buildlist",
    "demo",
    "other",
  ]);
  assert.deepEqual(argvOf(byFlag("catkin", "--buildlist"), "off"), [
    "--buildlist",
    "off",
  ]);
  assert.deepEqual(argvOf(byFlag("catkin", "--jobs"), "4"), ["--jobs", "4"]);
});

test("another option goes in by its name and its value; one that is set is known by its flag", () => {
  const other = byFlag("colcon", "--option");
  assert.deepEqual(argvOf(other, "on", "cmake-clean-cache"), [
    "--option",
    "cmake-clean-cache",
    "on",
  ]);
  assert.deepEqual(argvOf(other, "", "cmake-clean-cache"), [
    "--option",
    "cmake-clean-cache",
    "off",
  ]);
  const set = offered("colcon", setNow(SAID)).find(
    (one) => one.flag === "--option packages-select",
  )!;
  assert.deepEqual(argvOf(set, "a"), ["--option", "packages-select", "a"]);
  assert.equal(set.label, "$(tools) --option packages-select");
});

test("what would not do is said before rbm is asked", () => {
  assert.equal(
    refusalOf(byFlag("colcon", "--parallel-workers"), "8"),
    undefined,
  );
  assert.equal(
    refusalOf(byFlag("colcon", "--parallel-workers"), ""),
    undefined,
  );
  assert.equal(
    refusalOf(byFlag("colcon", "--parallel-workers"), "many"),
    "A whole number, or nothing",
  );
  assert.equal(
    refusalOf(byFlag("catkin", "--jobs"), "-1"),
    "A whole number, or nothing",
  );
  assert.equal(
    refusalOf(
      byFlag("colcon", "--event-handlers"),
      "console_direct+ console_cohesion-",
    ),
    undefined,
  );
  assert.equal(
    refusalOf(byFlag("colcon", "--event-handlers"), "console_direct"),
    "Handlers of colcon with + or - at their end, a space between them; nothing takes the option out",
  );
  assert.equal(
    refusalOf(byFlag("colcon", "--cmake-target"), "a b"),
    "One word, or nothing",
  );
  assert.equal(
    refusalOf(byFlag("colcon", "--cmake-args"), "-DA=1 -DB=2"),
    undefined,
  );
  // Another option: nothing typed takes it out, as `off` does.
  assert.equal(refusalOf(byFlag("colcon", "--option"), ""), undefined);
  assert.equal(refusalOf(byFlag("colcon", "--option"), "off"), undefined);
  assert.equal(refusalOf(byFlag("colcon", "--option"), "true"), undefined);
});

test("what was written or taken out is said as it would be typed: a switch alone, an option taken out without off", () => {
  assert.equal(
    typedOf(byFlag("colcon", "--symlink-install"), ["--symlink-install", "on"]),
    "--symlink-install",
  );
  assert.equal(
    typedOf(byFlag("colcon", "--symlink-install"), [
      "--symlink-install",
      "off",
    ]),
    "--symlink-install",
  );
  assert.equal(
    typedOf(byFlag("colcon", "--parallel-workers"), [
      "--parallel-workers",
      "8",
    ]),
    "--parallel-workers 8",
  );
  assert.equal(
    typedOf(byFlag("colcon", "--parallel-workers"), [
      "--parallel-workers",
      "off",
    ]),
    "--parallel-workers",
  );
  assert.equal(
    typedOf(byFlag("colcon", "--event-handlers"), [
      "--event-handlers",
      "console_direct+",
      "console_cohesion-",
    ]),
    "--event-handlers console_direct+ console_cohesion-",
  );
  assert.equal(
    typedOf(byFlag("colcon", "--option"), [
      "--option",
      "cmake-clean-cache",
      "on",
    ]),
    "--option cmake-clean-cache on",
  );
  assert.equal(
    typedOf(byFlag("colcon", "--option"), [
      "--option",
      "cmake-clean-cache",
      "off",
    ]),
    "--option cmake-clean-cache",
  );
});
