#!/usr/bin/env node
// Path guard regression tests: the renderer may only touch exposed roots.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createPathGuard } = require("../../src/main/path_guard.js");

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "abcarus-path-guard-"));
const allowed = path.join(sandbox, "library");
const otherRoot = path.join(sandbox, "outside");
const nested = path.join(allowed, "sub", "tune.abc");
fs.mkdirSync(path.join(allowed, "sub"), { recursive: true });
fs.mkdirSync(otherRoot, { recursive: true });
fs.writeFileSync(nested, "X:1\nT:Test\nK:C\nCDEF|\n");
fs.writeFileSync(path.join(otherRoot, "secret.txt"), "do not read\n");

let symlinkCreated = false;
const linkPath = path.join(allowed, "escape.txt");
try {
  fs.symlinkSync(path.join(otherRoot, "secret.txt"), linkPath);
  symlinkCreated = true;
} catch {
  // Some CI filesystems disallow symlinks; the lexical checks still run.
}

const guard = createPathGuard({ fs, path });

try {
  await guard.addRoot(allowed);

  assert.equal((await guard.check(nested)).ok, true, "file inside a root is allowed");
  assert.equal(
    (await guard.check(path.join(allowed, "sub"))).ok,
    true,
    "directory inside a root is allowed",
  );
  assert.equal(
    (await guard.check(path.join(otherRoot, "secret.txt"))).ok,
    false,
    "file outside every root is denied",
  );

  const denied = await guard.check(path.join(otherRoot, "secret.txt"));
  assert.equal(denied.code, "EACCES_GUARDED");

  assert.equal((await guard.check("relative/path.abc")).ok, false, "relative path is denied");
  assert.equal((await guard.check("")).ok, false, "empty path is denied");
  assert.equal((await guard.check(`${allowed}/../../${path.basename(otherRoot)}/secret.txt`)).ok, false,
    "traversal outside a root is denied");

  // Save-as target may not exist yet but must stay under an allowed root.
  assert.equal((await guard.check(path.join(allowed, "new-tune.abc"))).ok, true,
    "nonexistent target under an allowed root is allowed");

  if (symlinkCreated) {
    assert.equal((await guard.check(linkPath)).ok, false, "symlink escaping a root is denied");
  }

  // File grants intentionally allow the parent directory for save-as. A
  // directory grant must not widen to the parent (recent:folder regression).
  {
    const fileGrantGuard = createPathGuard({ fs, path });
    await fileGrantGuard.addRoot(allowed);
    fileGrantGuard.grantSync(allowed);
    assert.ok(
      fileGrantGuard.snapshot().directories.some((entry) => path.resolve(entry) === path.resolve(path.dirname(allowed))),
      "file semantics should record the parent for save-as",
    );
    const folderGrantGuard = createPathGuard({ fs, path });
    await folderGrantGuard.addRoot(allowed);
    folderGrantGuard.grantSync(allowed, { directory: true });
    assert.ok(
      !folderGrantGuard.snapshot().directories.some((entry) => path.resolve(entry) === path.resolve(path.dirname(allowed))),
      "directory semantics must not record the parent directory",
    );
  }

  // Dialog grant: exact file and its directory become usable.
  await guard.grant(path.join(otherRoot, "secret.txt"));
  assert.equal((await guard.check(path.join(otherRoot, "secret.txt"))).ok, true,
    "explicitly granted file is allowed");
  assert.equal((await guard.check(path.join(otherRoot, "sibling.txt"))).ok, true,
    "sibling of a granted file (save-as) is allowed");

  // Directory grant.
  const grantedDir = path.join(sandbox, "picked");
  fs.mkdirSync(grantedDir, { recursive: true });
  await guard.grant(grantedDir, { directory: true });
  assert.equal((await guard.check(path.join(grantedDir, "x.abc"))).ok, true,
    "file inside a granted directory is allowed");

  // NUL byte must never reach fs.
  assert.equal((await guard.check(`${allowed}/bad\u0000name.abc`)).ok, false, "NUL byte is denied");

  const snapshot = guard.snapshot();
  assert.ok(snapshot.roots.some((root) => root === allowed), "root is recorded");
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true });
}

console.log("path guard harness: all tests passed");
