import assert from "node:assert/strict";
import test from "node:test";

import type * as vscode from "vscode";

import { actionOf, launchOf } from "../../debug/launch.ts";

/** A configuration as a user may write it: much is left out. */
const config = (what: object): vscode.DebugConfiguration =>
  what as vscode.DebugConfiguration;

test("a launch takes what a configuration names, and fills in what it leaves", () => {
  assert.deepEqual(
    launchOf(
      config({
        type: "rbm",
        request: "launch",
        name: "Start talker",
        service: "talker",
      }),
      "/ws",
      100,
    ),
    {
      type: "rbm",
      request: "launch",
      name: "Start talker",
      service: "talker",
      action: "start",
      directory: "/ws",
      followLogs: true,
      stopOnDisconnect: true,
      lines: 100,
    },
  );
  // As rbm takes a unit: with or without the suffix.
  assert.equal(
    launchOf(config({ service: "talker.service" }), "/ws", 100).service,
    "talker",
  );
  assert.equal(
    launchOf(config({ service: "talker", lines: 40 }), "/ws", 100).lines,
    40,
  );
  assert.equal(
    launchOf(config({ service: "talker", lines: "40" }), "/ws", 100).lines,
    100,
  );
  const said = launchOf(
    config({ service: "talker", followLogs: false, stopOnDisconnect: false }),
    "/ws",
    100,
  );
  // Only a `false` is heard: anything else is the default.
  assert.equal(said.followLogs, false);
  assert.equal(said.stopOnDisconnect, false);
  assert.equal(
    launchOf(config({ service: "talker", followLogs: "no" }), "/ws", 100)
      .followLogs,
    true,
  );
});

test("the action of a configuration is stop, restart, logs or start; its name follows", () => {
  assert.equal(actionOf(config({ action: "stop" })), "stop");
  assert.equal(actionOf(config({ action: "restart" })), "restart");
  // Logs is kept as it is: the session reads the journal and starts nothing.
  assert.equal(actionOf(config({ action: "logs" })), "logs");
  assert.equal(actionOf(config({})), "start");
  assert.equal(
    launchOf(config({ service: "talker" }), "/ws", 100).name,
    "start talker",
  );
  assert.equal(
    launchOf(config({ service: "talker", name: "" }), "/ws", 100).name,
    "start talker",
  );
});
