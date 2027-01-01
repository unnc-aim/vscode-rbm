import assert from "node:assert/strict";
import { test } from "node:test";
import { lineOf, nameOf, shellWord } from "../../cli/line.ts";

/** rbm as it was found: `version` and `json` are not read here. */
const rbm = (path: string) => ({
  path,
  version: "rbm 0.1.2",
  json: true,
});

test("a word is quoted where the shell would read something into it", () => {
  assert.equal(shellWord("talker"), "talker");
  assert.equal(shellWord("--lines"), "--lines");
  assert.equal(shellWord("/usr/local/bin/rbm"), "/usr/local/bin/rbm");
  assert.equal(shellWord("my service"), "'my service'");
  assert.equal(shellWord("it's"), `'it'\\''s'`);
  assert.equal(shellWord(""), "''");
  assert.equal(shellWord("a;b"), "'a;b'");
});

test("the line runs rbm by its name where the PATH has it, by where it was found otherwise", () => {
  const path = process.env.PATH;
  process.env.PATH = `/usr/bin:${"/opt/tools/bin"}`;
  try {
    assert.equal(
      lineOf(rbm("/usr/bin/rbm"), ["start", "talker"]),
      "rbm start talker",
    );
    // A directory of the PATH that only ends the same does not count.
    assert.equal(
      lineOf(rbm("/opt/tools/sbin/rbm"), ["status", "--json"]),
      "/opt/tools/sbin/rbm status --json",
    );
    assert.equal(
      lineOf(rbm("/opt/tools/bin/rbm"), ["logs", "talker", "--lines", "5"]),
      "rbm logs talker --lines 5",
    );
  } finally {
    process.env.PATH = path;
  }
  assert.equal(
    lineOf(rbm("/home/a b/.local/bin/rbm"), ["start", "two words"]),
    "'/home/a b/.local/bin/rbm' start 'two words'",
  );
});

test("the terminal of a service is named by the service, and the one of its journal says so", () => {
  assert.equal(nameOf("act", "talker"), "RBM: talker");
  assert.equal(nameOf("logs", "talker"), "RBM: logs talker");
});
