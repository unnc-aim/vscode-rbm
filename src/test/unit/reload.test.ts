import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { asks, markerPath, Reload, written } from "../../dev/reload.ts";

const DEFAULT = "/home/me/.config/vscode-rbm/dev-reload";

test("the marker is under the configuration directory of the user", () => {
  assert.equal(markerPath(undefined, "/home/me"), DEFAULT);
  assert.equal(markerPath("", "/home/me"), DEFAULT);
  assert.equal(
    markerPath("/data/config", "/home/me"),
    "/data/config/vscode-rbm/dev-reload",
  );
  // A relative one names no directory: the default is taken.
  assert.equal(markerPath("config", "/home/me"), DEFAULT);
});

test("a marker that appears or is written counts; one that goes, or stays, does not", () => {
  assert.equal(written(undefined, undefined), false);
  assert.equal(written(1, 1), false);
  assert.equal(written(1, undefined), false);
  assert.equal(written(undefined, 1), true);
  assert.equal(written(1, 2), true);
});

test("the manifest of this build asks for the extension host alone, another for the window", () => {
  assert.equal(asks("abc", "abc"), "restart");
  assert.equal(asks("abc", "abd"), "reload");
  assert.equal(asks(undefined, "abc"), "reload");
  // No manifest of its own to compare with: nothing says it is code alone.
  assert.equal(asks("abc", undefined), "reload");
});

test("the watcher says when the marker is written, and what it asks for", async () => {
  const root = mkdtempSync(join(tmpdir(), "rbm-reload-"));
  try {
    const extension = join(root, "extension");
    mkdirSync(extension, { recursive: true });
    const marker = markerPath(join(root, "config"), root);
    mkdirSync(dirname(marker), { recursive: true });
    const manifest = join(extension, "package.json");
    writeFileSync(manifest, '{"name": "vscode-rbm"}\n');
    const own = createHash("sha256")
      .update('{"name": "vscode-rbm"}\n')
      .digest("hex");
    const seen: string[] = [];
    const mark = (content: string, at: number): void => {
      writeFileSync(marker, content);
      // A filesystem may keep the time of a file to the second: the marker is written at a time of its own.
      utimesSync(marker, at, at);
    };
    const settle = async (): Promise<void> => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    };

    // A marker left by an earlier build is the baseline: nothing is said of it.
    mark(own, 1);
    const watcher = new Reload(
      extension,
      (what) => seen.push(what),
      marker,
      10,
    );
    await settle();
    assert.deepEqual(seen, []);

    mark(own, 2);
    await settle();
    assert.deepEqual(seen, ["restart"]);

    mark("another build", 3);
    await settle();
    assert.deepEqual(seen, ["restart", "reload"]);

    rmSync(marker);
    await settle();
    assert.deepEqual(seen, ["restart", "reload"]);

    // Appearing again is written again.
    mark(own, 4);
    await settle();
    assert.deepEqual(seen, ["restart", "reload", "restart"]);

    // Gone with the extension: the marker is no longer looked at.
    watcher.dispose();
    mark("another build", 5);
    await settle();
    assert.deepEqual(seen, ["restart", "reload", "restart"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
