import assert from "node:assert/strict";
import { test } from "node:test";
import { readDoctor, readListing, readStatus } from "../../rbm/json.ts";
import { DOCTOR, LISTING, STATUS } from "./fixtures.ts";

test("what `rbm status --json` says is read, field by field", () => {
  const status = readStatus(STATUS);
  assert.deepEqual(status.summary, {
    services: 3,
    active: 1,
    inactive: 1,
    failed: 1,
    restarting: 0,
    changing: 0,
  });
  assert.equal(status.workspace, "/home/rob/robot_ws");
  const [talker, listener, driver] = status.services;
  // Up and healthy: what the manager says of the unit, and what the checks came to.
  assert.deepEqual(talker, {
    name: "talker",
    unit: "talker.service",
    from: "/home/rob/robot_ws/rbm.toml",
    description: "Talks",
    command: "ros2 run demo_nodes_cpp talker",
    state: "active",
    subState: "running",
    activeState: "active",
    loadState: "loaded",
    unitFileState: "enabled",
    activeForSeconds: 312,
    restarts: 0,
    result: "success",
    exit: null,
    start: "auto",
    stop: "auto",
    enable: true,
    requires: [],
    health: { status: "healthy", failing: [], failures: 0 },
    hint: null,
  });
  // Failed: how its last run ended, how often the manager started it again, and why its checks fail.
  assert.deepEqual(
    {
      state: listener.state,
      exit: listener.exit,
      restarts: listener.restarts,
      result: listener.result,
      activeForSeconds: listener.activeForSeconds,
      health: listener.health,
      hint: listener.hint,
    },
    {
      state: "failed",
      exit: { status: 3 },
      restarts: 3,
      result: "exit-code",
      activeForSeconds: null,
      health: {
        status: "unhealthy",
        failing: ["the line `EtherCAT connected` is not in the log"],
        failures: 2,
      },
      hint: "the line `EtherCAT connected` is not in the log, exit status 3, restarted 3 times · rbm logs listener",
    },
  );
  assert.deepEqual(listener.requires, ["talker.service"]);
  // A unit that is not installed: nothing of the manager is said of it, and `rbm apply` is what it takes.
  assert.deepEqual(
    {
      state: driver.state,
      start: driver.start,
      description: driver.description,
      subState: driver.subState,
      activeState: driver.activeState,
      loadState: driver.loadState,
      activeForSeconds: driver.activeForSeconds,
      restarts: driver.restarts,
      result: driver.result,
      exit: driver.exit,
      health: driver.health,
      hint: driver.hint,
    },
    {
      state: "missing",
      start: "manual",
      description: null,
      subState: null,
      activeState: null,
      loadState: null,
      activeForSeconds: null,
      restarts: null,
      result: null,
      exit: null,
      health: null,
      hint: "run `rbm apply`",
    },
  );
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

test("a service in a restart loop is `restarting`, and one ended by a signal says the signal", () => {
  const doc = JSON.parse(STATUS);
  doc.summary = { ...doc.summary, failed: 2, restarting: 1 };
  doc.services[2] = {
    ...doc.services[1],
    name: "crasher",
    unit: "crasher.service",
    state: "restarting",
    sub_state: "auto-restart",
    active_state: "activating",
    active_for_seconds: 4,
    restarts: 15,
    result: "signal",
    exit: { signal: "9" },
    health: { status: "starting", failing: [], failures: 0 },
  };
  const status = readStatus(JSON.stringify(doc));
  assert.deepEqual([status.summary.failed, status.summary.restarting], [2, 1]);
  const crasher = status.services[2];
  assert.deepEqual(
    {
      state: crasher.state,
      exit: crasher.exit,
      restarts: crasher.restarts,
      activeForSeconds: crasher.activeForSeconds,
      health: crasher.health,
    },
    {
      state: "restarting",
      exit: { signal: "9" },
      restarts: 15,
      activeForSeconds: 4,
      health: { status: "starting", failing: [], failures: 0 },
    },
  );
  // A word a newer rbm writes for a health is shown as the worst this extension knows.
  const odd = readStatus(
    STATUS.replace('"status": "healthy"', '"status": "later"'),
  );
  assert.equal(odd.services[0].health?.status, "unhealthy");
  // A health that is not what it should be refuses the document.
  assert.throws(
    () => readStatus(STATUS.replace('"failures": 0', '"failures": "none"')),
    /`services\[0\]\.health\.failures` is not a number/,
  );
});

test("what a newer rbm adds is ignored, and a state it writes is shown as the nearest", () => {
  const withMore = STATUS.replace(
    '"hint": "run `rbm apply`"',
    '"hint": "run `rbm apply`", "log": "/var/log/journal"',
  ).replace('"state": "active"', '"state": "deactivating"');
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
  // Whether the workspace is built; an rbm that does not say built the workspace it lists.
  assert.equal(listing.built, true);
  assert.equal(
    readListing(LISTING.replace('"built": true', '"built": false')).built,
    false,
  );
  assert.equal(
    readListing(LISTING.replace('  "built": true,\n', "")).built,
    true,
  );
  // A way that is neither is a launch file.
  const odd = readListing(LISTING.replace('"how": "run"', '"how": "later"'));
  assert.equal(odd.packages[0].ways[1].how, "launch");
  assert.throws(
    () => readListing(LISTING.replace('"in_file": true', '"in_file": "yes"')),
    /rbm add --list printed what this extension does not read: `packages\[0\].ways\[1\]\.in_file` is not a boolean/,
  );
});

test("what `rbm doctor --json` says is read: each check, with how it came out and what to do", () => {
  const doctor = readDoctor(DOCTOR);
  assert.deepEqual(doctor.summary, {
    checks: 6,
    ok: 3,
    warnings: 1,
    errors: 2,
  });
  const [manager, ros, commands, talker] = doctor.checks;
  assert.deepEqual(manager, {
    name: "manager",
    status: "ok",
    message: "systemd 255 is running",
    help: null,
  });
  assert.equal(ros.name, "ros");
  assert.equal(commands.status, "warning");
  assert.equal(
    commands.help,
    "build the workspace for a package of its own, or source the ROS that has the rest",
  );
  assert.deepEqual(talker, {
    name: "talker.service",
    status: "error",
    message: "talker.service is not installed: its unit file is missing",
    help: "run `rbm apply`",
  });
  // A word a newer rbm writes is shown as the worst; a document that is not what it should be is refused.
  const odd = readDoctor(
    DOCTOR.replace('"status": "warning"', '"status": "later"'),
  );
  assert.equal(odd.checks[2].status, "error");
  assert.throws(
    () => readDoctor(DOCTOR.replace('"ok": 3', '"ok": "three"')),
    /rbm doctor --json printed what this extension does not read: `summary\.ok` is not a number/,
  );
  assert.throws(
    () => readDoctor(DOCTOR.replace('"help": null', '"help": 7')),
    /`checks\[0\]\.help` is not a string/,
  );
  assert.throws(() => readDoctor(""), /rbm doctor --json did not print JSON/);
});
