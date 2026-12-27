import assert from "node:assert/strict";
import { test } from "node:test";
import { readStatus, type ServiceStatus } from "../../rbm/json.ts";
import { actionsOf, stateWord } from "../../rbm/state.ts";
import { STATUS } from "./fixtures.ts";

/** The first service of the status, as `rbm` says it is in `state`. */
function inState(state: string): ServiceStatus {
  const status = readStatus(
    STATUS.replace('"state": "missing"', `"state": "${state}"`),
  );
  return status.services[0];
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
  ];
  for (const [state, word] of words)
    assert.equal(stateWord(inState(state)), word);
});
