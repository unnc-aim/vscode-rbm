import assert from "node:assert/strict";
import { test } from "node:test";
import { readStatus, type ServiceStatus } from "../../rbm/json.ts";
import {
  actionsOf,
  exitWord,
  healthWord,
  stateWord,
  upFor,
} from "../../rbm/state.ts";
import { STATUS } from "./fixtures.ts";

/** A service as `rbm` says it is in `state`: the one of the status whose unit is not installed, with what else the document says of it, by the names of the document. */
function inState(
  state: string,
  said: Record<string, unknown> = {},
): ServiceStatus {
  const doc = JSON.parse(STATUS);
  const service = { ...doc.services[2], state, ...said };
  return readStatus(JSON.stringify({ ...doc, services: [service] }))
    .services[0];
}

test("a service has the buttons of what may be done to it as it is", () => {
  // Running: nothing to start.
  assert.deepEqual(actionsOf(inState("active")), ["stop", "restart", "logs"]);
  // Not running: nothing to stop, nothing to restart.
  assert.deepEqual(actionsOf(inState("inactive")), ["start", "logs"]);
  // Failed is not stopped: `stop` clears it.
  assert.deepEqual(actionsOf(inState("failed")), ["start", "stop", "logs"]);
  // On its way up or down: left to get there.
  assert.deepEqual(actionsOf(inState("changing")), ["logs"]);
  // Started again by the manager: not started again from here, but it can be stopped.
  assert.deepEqual(actionsOf(inState("restarting")), [
    "stop",
    "restart",
    "logs",
  ]);
  // Not installed: `rbm apply` writes the unit; nothing else can be done.
  assert.deepEqual(actionsOf(inState("missing")), []);
});

test("where nothing was read of a service, every button stays", () => {
  assert.deepEqual(actionsOf(null), ["start", "stop", "restart", "logs"]);
});

test("a state is called what it is, and nothing read is unknown", () => {
  assert.equal(stateWord(null), "unknown");
  const words = [
    ["active", "running"],
    ["inactive", "stopped"],
    ["failed", "failed"],
    ["changing", "changing"],
    ["missing", "missing"],
    ["restarting", "restarting"],
  ];
  for (const [state, word] of words)
    assert.equal(stateWord(inState(state)), word);
});

test("the health of a service is called what the checks came to, and nothing where there are none", () => {
  const health = (status: "starting" | "healthy" | "unhealthy") =>
    inState("active", { health: { status, failing: [], failures: 0 } });
  assert.equal(healthWord(health("healthy")), "healthy");
  assert.equal(healthWord(health("starting")), "starting");
  assert.equal(healthWord(health("unhealthy")), "unhealthy");
  assert.equal(healthWord(inState("active")), null);
  assert.equal(healthWord(null), null);
});

test("how long a service is up, and how it ended, as `rbm status` writes them", () => {
  const up: [number, string][] = [
    [0, "0s"],
    [12, "12s"],
    [59, "59s"],
    [60, "1m"],
    [300, "5m"],
    [3599, "59m"],
    [3600, "1h00m"],
    [11040, "3h04m"],
    [86399, "23h59m"],
    [86400, "1d"],
    [172800, "2d"],
  ];
  for (const [seconds, word] of up) {
    assert.equal(upFor(seconds), word);
    assert.equal(
      upFor(
        inState("active", { active_for_seconds: seconds }).activeForSeconds,
      ),
      word,
    );
  }
  assert.equal(upFor(null), null);
  assert.equal(upFor(inState("active").activeForSeconds), null);
  assert.equal(
    exitWord(inState("failed", { exit: { status: 3 } })),
    "exit status 3",
  );
  assert.equal(
    exitWord(inState("restarting", { exit: { signal: "9" } })),
    "signal 9",
  );
  assert.equal(exitWord(inState("failed")), null);
  assert.equal(exitWord(null), null);
});
