#!/usr/bin/env node
// Single entry point for the ABCarus test suite.
//
// Every `test:*` script in package.json is discovered automatically, so a new
// harness cannot be forgotten (the old hand-written `test:quick` chain silently
// orphaned 23 of 86 tests). Groups are derived from the script name:
//
//   test:ui-*      needs Electron + a display (run by CI under xvfb)
//   meta scripts   test:quick / test:all / test:release-preflight (not tests)
//   everything     code tests, no display required
//
// Usage:
//   node tests/run-all.mjs            # code tests (used by `npm run test:quick`)
//   node tests/run-all.mjs --all      # code + UI smokes (used by `npm test`)
//   node tests/run-all.mjs --list
//   node tests/run-all.mjs --filter transpose --verbose
//   node tests/run-all.mjs --bail --timeout 300000
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const scripts = pkg.scripts || {};

const META_SCRIPTS = new Set(["test:quick", "test:all", "test:release-preflight"]);
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const needsShell = process.platform === "win32";

function parseArgs(argv) {
  const options = {
    all: false,
    list: false,
    verbose: false,
    bail: false,
    filter: "",
    timeoutMs: 600000,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--all") options.all = true;
    else if (arg === "--quick") options.all = false;
    else if (arg === "--list") options.list = true;
    else if (arg === "--verbose") options.verbose = true;
    else if (arg === "--bail") options.bail = true;
    else if (arg === "--filter") options.filter = String(argv[++i] || "");
    else if (arg.startsWith("--filter=")) options.filter = arg.slice("--filter=".length);
    else if (arg === "--timeout") options.timeoutMs = Number(argv[++i]) || options.timeoutMs;
    else if (arg.startsWith("--timeout="))
      options.timeoutMs = Number(arg.slice("--timeout=".length)) || options.timeoutMs;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        readFileSync(fileURLToPath(import.meta.url), "utf8")
          .split("\n")
          .slice(0, 22)
          .join("\n"),
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return options;
}

function collectTests(options) {
  const code = [];
  const ui = [];
  for (const [name, command] of Object.entries(scripts)) {
    if (!name.startsWith("test:") || META_SCRIPTS.has(name)) continue;
    const item = { name, command };
    if (name.startsWith("test:ui-")) ui.push(item);
    else code.push(item);
  }
  // An explicit filter searches both groups, so `--filter ui-` works without
  // having to pass `--all` (CI runs the UI smokes that way under xvfb).
  const selected = options.all || options.filter ? [...code, ...ui] : code;
  if (!options.filter) return selected;
  const needle = options.filter.toLowerCase();
  return selected.filter((item) => item.name.toLowerCase().includes(needle));
}

function describeSelection(options) {
  if (options.filter) return ` (filter: ${options.filter})`;
  return options.all ? " (code + UI)" : " (code only)";
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds - minutes * 60)}s`;
}

function runOne(item, options) {
  const startedAt = Date.now();
  const result = spawnSync(npmCommand, ["run", "-s", item.name], {
    cwd: repoRoot,
    env: { ...process.env, FORCE_COLOR: "0" },
    encoding: "utf8",
    timeout: options.timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    shell: needsShell,
  });
  const durationMs = Date.now() - startedAt;
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  const timedOut = result.error && result.error.code === "ETIMEDOUT";
  const ok = !timedOut && result.status === 0;
  return {
    ok,
    timedOut,
    durationMs,
    output,
    status: result.status,
    signal: result.signal,
  };
}

function printFailure(item, result) {
  const lines = String(result.output || "")
    .trimEnd()
    .split("\n");
  const tail = lines.slice(-120);
  console.error(`\n--- FAIL ${item.name} (${formatDuration(result.durationMs)}) ---`);
  if (result.timedOut) console.error(`timed out after ${formatDuration(result.durationMs)}`);
  for (const line of tail) console.error(line);
  console.error(`--- end of ${item.name} ---\n`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const tests = collectTests(options);

  if (options.list) {
    for (const item of tests) console.log(`${item.name}\t${item.command}`);
    console.log(`\n${tests.length} test(s) matched`);
    return 0;
  }

  if (!tests.length) {
    console.error("No tests matched.");
    return 2;
  }

  const totalStartedAt = Date.now();
  const failures = [];
  console.log(`Running ${tests.length} test(s)${describeSelection(options)}\n`);

  for (let index = 0; index < tests.length; index += 1) {
    const item = tests[index];
    const label = `[${String(index + 1).padStart(2, " ")}/${tests.length}]`;
    process.stdout.write(`${label} ${item.name} ... `);
    const result = runOne(item, options);
    if (result.ok) {
      console.log(`ok (${formatDuration(result.durationMs)})`);
      if (options.verbose) console.log(result.output.trimEnd());
    } else {
      console.log(`FAILED (${formatDuration(result.durationMs)})`);
      failures.push({ item, result });
      if (options.verbose) console.log(result.output.trimEnd());
      if (options.bail) break;
    }
  }

  if (failures.length) {
    for (const failure of failures) printFailure(failure.item, failure.result);
    console.error(
      `${failures.length} of ${tests.length} test(s) failed in ${formatDuration(Date.now() - totalStartedAt)}`,
    );
    for (const failure of failures) console.error(`  - ${failure.item.name}`);
    return 1;
  }

  console.log(`\nAll ${tests.length} test(s) passed in ${formatDuration(Date.now() - totalStartedAt)}`);
  return 0;
}

process.exitCode = main();
