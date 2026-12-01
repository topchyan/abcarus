#!/usr/bin/env node
// Guards the renderer-side path helpers that replaced Node's `path` bridge
// (required for sandboxed preload). Covers POSIX, Windows, mixed and unicode.
import assert from "node:assert/strict";
import { basename, dirname, join } from "../../src/renderer/io/path_basics.mjs";

assert.equal(basename("/home/user/tunes/session.abc"), "session.abc");
assert.equal(basename("session.abc"), "session.abc");
assert.equal(basename("/home/user/tunes/"), "tunes");
assert.equal(basename("C:\\Users\\me\\tunes\\session.abc"), "session.abc");
assert.equal(basename("C:\\Users\\me\\tunes\\"), "tunes");
assert.equal(basename("/"), "");
assert.equal(basename(""), "");

assert.equal(dirname("/home/user/tunes/session.abc"), "/home/user/tunes");
assert.equal(dirname("/home/user/tunes/"), "/home/user");
assert.equal(dirname("/session.abc"), "/");
assert.equal(dirname("session.abc"), ".");
assert.equal(dirname("C:\\Users\\me\\session.abc"), "C:\\Users\\me");
assert.equal(dirname("C:\\session.abc"), "C:\\");
assert.equal(dirname("/home/user/with space/файл.abc"), "/home/user/with space");

assert.equal(join("/home/user", "tunes", "session.abc"), "/home/user/tunes/session.abc");
assert.equal(join("/home/user/", "/tunes/", "/session.abc"), "/home/user/tunes/session.abc");
assert.equal(join("/", "tunes"), "/tunes");
assert.equal(join("C:\\Users\\me", "tunes", "session.abc"), "C:\\Users\\me\\tunes\\session.abc");
assert.equal(join("C:\\Users\\me\\", "tunes"), "C:\\Users\\me\\tunes");
assert.equal(join("/home/user", ""), "/home/user");
assert.equal(join("", "tunes"), "tunes");
assert.equal(join(), ".");
assert.equal(join("/home/user", "with space", "файл.abc"), "/home/user/with space/файл.abc");

// Round-trip: a normal file path must survive split + rejoin.
for (const filePath of [
  "/home/user/tunes/collection.abc",
  "/home/user/with space/collection.abc",
  "C:\\Users\\me\\tunes\\collection.abc",
]) {
  assert.equal(join(dirname(filePath), basename(filePath)), filePath);
}

// The dev-only kitchen path derivation (renderer.js location -> repo root).
const rendererPath = "/home/user/project/src/renderer/index.html";
const rootDir = dirname(dirname(dirname(rendererPath)));
assert.equal(rootDir, "/home/user/project");
assert.equal(join(rootDir, "kitchen", "debug_dumps"), "/home/user/project/kitchen/debug_dumps");

console.log("path basics harness: all tests passed");
