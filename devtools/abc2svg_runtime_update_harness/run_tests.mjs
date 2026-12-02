#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyRuntimeTransactional,
  verifyRuntime,
} from "../../scripts/abc2svg_runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "config", "abc2svg-runtime.json"), "utf8"));
const archive = path.join(root, manifest.upstream.archiveUrl);

if (!fs.existsSync(archive)) {
  console.log("abc2svg runtime update harness: skipped (qualified archive is not available locally)");
} else {
  verifyRuntime();
  const configBefore = fs.readFileSync(path.join(root, "config", "abc2svg-runtime.json"), "utf8");
  const patchesBefore = fs.readdirSync(path.join(root, "patches", "abc2svg")).sort();

  assert.throws(
    () => applyRuntimeTransactional(archive, {
      verifyRunner: () => { throw new Error("simulated abc2svg harness failure"); },
    }),
    /previous runtime, config and patches were restored/
  );

  verifyRuntime();
  assert.equal(
    fs.readFileSync(path.join(root, "config", "abc2svg-runtime.json"), "utf8"),
    configBefore,
    "failed abc2svg apply must restore config/abc2svg-runtime.json"
  );
  assert.deepEqual(
    fs.readdirSync(path.join(root, "patches", "abc2svg")).sort(),
    patchesBefore,
    "failed abc2svg apply must restore patches/abc2svg"
  );
  console.log("abc2svg runtime update harness: rollback test passed");
}
