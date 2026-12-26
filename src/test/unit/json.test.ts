import assert from "node:assert/strict";
import { test } from "node:test";
import { readListing, readStatus } from "../../rbm/json.ts";
import { LISTING, STATUS } from "./fixtures.ts";

test("what `rbm status --json` says is read, field by field", () => {
  const status = readStatus(STATUS);
  assert.deepEqual(status.summary, {
    services: 3,
    active: 0,
    inactive: 3,
    failed: 0,
    changing: 0,
  });
  assert.equal(status.workspace, "/home/rob/robot_ws");
  const [talker, listener, driver] = status.services;
  assert.deepEqual(
    {
      name: talker.name,
      unit: talker.unit,
      from: talker.from,
      description: talker.description,
      command: talker.command,
      state: talker.state,
      subState: talker.subState,
      unitFileState: talker.unitFileState,
      start: talker.start,
      stop: talker.stop,
      enable: talker.enable,
      requires: talker.requires,
      hint: talker.hint,
    },
    {
      name: "talker",
      unit: "talker.service",
      from: "/home/rob/robot_ws/rbm.toml",
      description: "Talks",
      command: "ros2 run demo_nodes_cpp talker",
      state: "missing",
      subState: null,
      unitFileState: null,
      start: "auto",
      stop: "auto",
      enable: true,
      requires: [],
      hint: "run `rbm apply`",
    },
  );
  assert.deepEqual(listener.requires, ["talker.service"]);
  assert.equal(driver.start, "manual");
  assert.equal(driver.description, null);
  assert.equal(status.workspaces?.length, 2);
  const [own, sub] = status.workspaces ?? [];
  assert.equal(own.own, true);
  assert.deepEqual(own.submodules, [
    {
      path: "src/a",
      directory: "/home/rob/robot_ws/src/a",
      state: "workspace",
      error: null,
    },
  ]);
  assert.equal(sub.own, false);
});

test("what a newer rbm adds is ignored, and a state it writes is shown as the nearest", () => {
  const withMore = STATUS.replace(
    '"hint": "run `rbm apply`"',
    '"hint": "run `rbm apply`", "log": "/var/log/journal"',
  ).replace('"state": "missing"', '"state": "deactivating"');
  const status = readStatus(withMore);
  assert.equal(status.services[0].state, "inactive");
  assert.equal(status.services.length, 3);
  // A policy that is neither is `auto`, as a service takes part unless it is said not to.
  const odd = readStatus(
    STATUS.replace('"start": "manual"', '"start": "later"'),
  );
  assert.equal(odd.services[2].start, "auto");
});

test("a field that is not what it should be refuses the document, not a guess", () => {
  const wrong = STATUS.replace('"enable": true', '"enable": "yes"');
  assert.throws(
    () => readStatus(wrong),
    /rbm status --json printed what this extension does not read: `services\[0\].enable` is not a boolean/,
  );
  // Still JSON, with a field of another kind than this extension reads: the refusal says which.
  const shaped = (key: string, value: unknown): string =>
    JSON.stringify({ ...JSON.parse(STATUS), [key]: value });
  assert.throws(
    () => readStatus(shaped("services", {})),
    /`services` is not an array/,
  );
  assert.throws(
    () => readStatus(shaped("summary", null)),
    /`summary` is not an object/,
  );
  assert.throws(
    () => readStatus("Services: 1, Active: 0\n"),
    /rbm status --json did not print JSON/,
  );
  // Not a document at all.
  assert.throws(() => readStatus(""), /did not print JSON/);
});

test("what `rbm add --list` says is read", () => {
  const listing = readListing(LISTING);
  assert.equal(listing.workspace, "/home/rob/robot_ws");
  assert.equal(listing.file, "/home/rob/robot_ws/rbm.toml");
  assert.deepEqual(listing.missing, []);
  const [referee] = listing.packages;
  assert.equal(referee.name, "referee");
  assert.equal(referee.external, false);
  const [launch, run] = referee.ways;
  assert.deepEqual(
    {
      how: launch.how,
      target: launch.target,
      command: launch.command,
      name: launch.name,
      description: launch.description,
      inFile: launch.inFile,
      sourceScripts: launch.sourceScripts,
      error: launch.error,
      configFiles: launch.configFiles,
    },
    {
      how: "launch",
      target: "referee_launch.py",
      command: "ros2 launch referee referee_launch.py",
      name: "referee",
      description: "referee",
      inFile: false,
      sourceScripts: null,
      error: null,
      configFiles: [],
    },
  );
  assert.deepEqual(launch.arguments, [
    {
      name: "serial_port",
      default: "/dev/ttyUSB0",
      description: "The serial port",
    },
    { name: "config_file", default: null, description: "The configuration" },
  ]);
  assert.equal(run.how, "run");
  assert.equal(run.inFile, true);
  assert.equal(run.configFiles.length, 1);
  // A way that is neither is a launch file.
  const odd = readListing(LISTING.replace('"how": "run"', '"how": "later"'));
  assert.equal(odd.packages[0].ways[1].how, "launch");
  assert.throws(
    () => readListing(LISTING.replace('"in_file": true', '"in_file": "yes"')),
    /rbm add --list printed what this extension does not read: `packages\[0\].ways\[1\]\.in_file` is not a boolean/,
  );
});
