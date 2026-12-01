#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const electronBinary = require("electron");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");
const args = new Set(process.argv.slice(2));

const env = { ...process.env };
env.ABCARUS_DEV_UI_SMOKE = "1";
env.ABCARUS_DEV_NO_MAXIMIZE = "1";
if (args.has("--visible")) env.ABCARUS_DEV_UI_SMOKE_VISIBLE = "1";
if (args.has("--playback")) env.ABCARUS_DEV_PLAYBACK_SMOKE = "1";
const playbackTuneArg = process.argv.slice(2).find((arg) => arg.startsWith("--playback-tune="));
if (playbackTuneArg) {
  const fixturePath = path.resolve(playbackTuneArg.slice("--playback-tune=".length));
  const xArg = process.argv.slice(2).find((arg) => arg.startsWith("--playback-x="));
  const xNumber = xArg ? xArg.slice("--playback-x=".length).trim() : "";
  const source = readFileSync(fixturePath, "utf8");
  const escapedX = xNumber.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startMatch = xNumber
    ? new RegExp(`^X:\\s*${escapedX}\\s*$`, "m").exec(source)
    : /^X:\s*\d+\s*$/m.exec(source);
  if (!startMatch) throw new Error(`Tune X:${xNumber || "?"} not found in ${fixturePath}`);
  const start = startMatch.index;
  const remainder = source.slice(start + startMatch[0].length);
  const next = /^X:\s*\d+\s*$/m.exec(remainder);
  const end = next ? start + startMatch[0].length + next.index : source.length;
  env.ABCARUS_DEV_PLAYBACK_SMOKE = "1";
  env.ABCARUS_DEV_PLAYBACK_FIXTURE = Buffer.from(source.slice(start, end), "utf8").toString("base64");
}
if (args.has("--loop-cycle")) {
  env.ABCARUS_DEV_PLAYBACK_SMOKE = "1";
  env.ABCARUS_DEV_LOOP_CYCLE_SMOKE = "1";
}
if (args.has("--loop-fixture-wrap")) env.ABCARUS_DEV_LOOP_FIXTURE_WRAP_SMOKE = "1";
if (args.has("--loop-real-time")) env.ABCARUS_DEV_LOOP_REAL_TIME_SMOKE = "1";
if (args.has("--count-in-scroll")) {
  env.ABCARUS_DEV_PLAYBACK_SMOKE = "1";
  env.ABCARUS_DEV_COUNT_IN_SCROLL_SMOKE = "1";
}
const tempUserData = mkdtempSync(path.join(os.tmpdir(), "abcarus-ui-smoke-"));
env.ABCARUS_DEV_USER_DATA = tempUserData;
if (args.has("--payload")) env.ABCARUS_DEV_PAYLOAD_SMOKE = "1";
if (args.has("--close")) env.ABCARUS_DEV_CLOSE_SMOKE = "1";
if (args.has("--transform")) env.ABCARUS_DEV_TRANSFORM_SMOKE = "1";
if (args.has("--transform-keys")) {
  env.ABCARUS_DEV_TRANSFORM_SMOKE = "1";
  env.ABCARUS_DEV_TRANSFORM_KEYS_SMOKE = "1";
}
const scoreSelectionArg = process.argv.slice(2).find((arg) => arg.startsWith("--score-selection="));
if (scoreSelectionArg) {
  const fixturePath = path.resolve(scoreSelectionArg.slice("--score-selection=".length));
  env.ABCARUS_DEV_SCORE_SELECTION_SMOKE = "1";
  env.ABCARUS_DEV_SCORE_SELECTION_SOURCE = Buffer.from(readFileSync(fixturePath, "utf8"), "utf8").toString("base64");
  const rangeArg = process.argv.slice(2).find((arg) => arg.startsWith("--score-selection-range="));
  if (rangeArg) env.ABCARUS_DEV_SCORE_SELECTION_RANGE = rangeArg.slice("--score-selection-range=".length);
  const inspectMsArg = process.argv.slice(2).find((arg) => arg.startsWith("--score-selection-inspect-ms="));
  if (inspectMsArg) env.ABCARUS_DEV_SCORE_SELECTION_INSPECT_MS = inspectMsArg.slice("--score-selection-inspect-ms=".length);
}
delete env.ELECTRON_RUN_AS_NODE;

// Run the app on a virtual X server on Linux so smoke windows never appear on
// the developer's desktop (Electron ignores setOpacity() on Linux and headless
// windows paint blank). The layout checks need a window manager on that display,
// because `win.maximize()` is a no-op without one. Pass --visible to watch a run
// on the real display instead.
function hasCommand(command) {
  if (process.platform !== "linux") return false;
  try {
    const probe = spawnSync("sh", ["-c", `command -v ${command}`], { stdio: "ignore" });
    return probe.status === 0;
  } catch {
    return false;
  }
}

const WINDOW_MANAGERS = ["openbox", "fluxbox", "matchbox-window-manager", "icewm", "i3", "twm"];
function findWindowManager() {
  return WINDOW_MANAGERS.find((candidate) => hasCommand(candidate)) || "";
}

const visible = args.has("--visible");
const noXvfb = process.env.ABCARUS_UI_SMOKE_NO_XVFB === "1";
const xvfbAvailable = !visible && !noXvfb && hasCommand("xvfb-run");
const windowManager = xvfbAvailable ? findWindowManager() : "";
const shellQuote = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

// Start the WM, wait until it owns the root window, and only then start Electron:
// a `maximize()` that arrives before the WM is ready is silently lost and the
// layout checks then measure an unmaximized window.
const waitForWindowManager = `
if command -v xprop >/dev/null 2>&1; then
  for i in $(seq 1 50); do
    xprop -root _NET_SUPPORTING_WM_CHECK >/dev/null 2>&1 && break
    sleep 0.1
  done
else
  sleep 2
fi
`;

let command = electronBinary;
let commandArgs = ["."];
if (xvfbAvailable && windowManager) {
  // On the virtual display the window is invisible anyway, and it must behave
  // like a normal (shown, maximized) window: a window parked off-screen and shown
  // inactive is not painted reliably by a real window manager.
  env.ABCARUS_DEV_UI_SMOKE_VISIBLE = "1";
  const inner = `${shellQuote(windowManager)} >/dev/null 2>&1 &\n${waitForWindowManager}\nexec ${shellQuote(electronBinary)} .`;
  command = "xvfb-run";
  commandArgs = ["-a", "--server-args=-screen 0 1440x900x24", "sh", "-c", inner];
  console.log(`[ui-smoke] running off-screen on xvfb (${windowManager}); pass --visible to watch`);
} else if (!visible && process.platform === "linux" && !process.env.DISPLAY) {
  console.error(
    "[ui-smoke] no display available for UI smokes. Install xvfb and a window manager " +
      "(sudo apt-get install -y xvfb openbox) or run with a desktop session.",
  );
  process.exit(2);
}

const child = spawn(command, commandArgs, {
  cwd: repoRoot,
  env,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (tempUserData) rmSync(tempUserData, { recursive: true, force: true });
  if (signal) process.exit(1);
  process.exit(Number.isFinite(code) ? code : 1);
});

child.on("error", () => {
  if (tempUserData) rmSync(tempUserData, { recursive: true, force: true });
  process.exit(1);
});
