import { strict as assert } from "node:assert";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import path from "node:path";
import { build } from "esbuild";
import { buildPerformanceTimeline } from "../../src/shared/performance_timeline.mjs";
import { registerVideoExport } from "../../src/main/video_export.js";

const bundle = await build({
  stdin: {
    contents: `export * from "./src/renderer/playback/performance_capture.js";
               export * from "./src/renderer/tools/import_export/video_score.js";
               export * from "./src/renderer/tools/import_export/video_frames.js";`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: "node", format: "esm",
});
const { createVideoScore, generateMidi, videoFrames } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const win = vm.createContext({ console, setTimeout, clearTimeout, navigator: { userAgent: "" }, exports: {} });
win.window = win;
for (const file of ["abc2svg-1", "snd-1", "midigen"]) {
  vm.runInContext(readFileSync(`third_party/abc2svg/${file}.js`, "utf8"), win);
}
const play = win.abc2svg.play_next;
function render(text) {
  const score = createVideoScore(text);
  win.user = { img_out: score.image, anno_stop: (...args) => score.annotate(win.abc, ...args) };
  win.abc = new win.abc2svg.Abc(win.user);
  win.abc.tosvg("test", score.text);
  score.prepare(win.abc.tunes);
  generateMidi(win, score.capture);
  assert.equal(win.abc2svg.play_next, play);
  return score.finish(win.abc.tunes[0][4]);
}
const source = "X:1\nT:Проба\nL:1/4\nM:4/4\nQ:1/4=120\nK:C\n|: z [CE] D E :|\nw: La la la\n[Q:1/4=60] G2-G2 |\n";
const score = render(source);
const { timeline, midi } = score;
assert.equal(score.title, "Проба");
assert.equal(midi[12] * 256 + midi[13], 500);
assert.equal(timeline.version, 1);
assert.equal(timeline.events[0].lyric, "La");
assert.equal(timeline.events.at(-1).measure, 2);
assert.deepEqual(JSON.parse(JSON.stringify(timeline)), timeline);
assert.deepEqual(timeline.events.map(e => e.startMs), [500,500,1000,1500,2500,2500,3000,3500,4000]);
assert.equal(timeline.durationMs, 8000);
assert.equal(timeline.events[0].sourceOffset, source.indexOf("[CE]"));
assert.deepEqual(timeline.events.slice(4,6).map(e => e.occurrence), [2,2]);
assert.equal(score.systems.length, 2);
const frames = videoFrames(score);
assert.equal(frames[0].boxes.length, 0);
assert.equal(frames[1].boxes.length, 1);
assert.equal(frames.at(-1).system, 1);
assert.equal(frames.at(-1).atMs, 8000);
assert.throws(() => buildPerformanceTimeline([{ startMs: NaN }]), /Invalid/);
const originalMidi = win.midigen;
win.midigen = () => { throw new Error("failed"); };
assert.throws(() => generateMidi(win, score.capture), /failed/);
assert.equal(win.abc2svg.play_next, play);
win.midigen = originalMidi;

const handlers = {};
const sender = Object.assign(new EventEmitter(), { isDestroyed: () => false });
const cleaned = [];
let canceled = true;
let copied = false;
registerVideoExport({
  path, ipcMain: { handle: (key, fn) => { handlers[key] = fn; } },
  fs: { promises: { mkdtemp: async () => "tmp", writeFile: async () => {} } },
  chooseOutput: async () => canceled ? null : { filePath: "Голоса 1.mp4" },
  runExecFile: async () => { throw new Error("encoder failed"); },
  cleanup: async dir => cleaned.push(dir), copyOutput: async () => { copied = true; },
});
const start = () => handlers["export:video:start"]({ sender }, new Uint8Array(midi));
const end = commit => handlers["export:video:end"]({ sender }, commit);
assert.ok((await start()).canceled);
canceled = false;
await start();
await assert.rejects(start(), /already/);
await assert.rejects(handlers["export:video:end"]({ sender: {} }, true), /idle/);
await assert.rejects(handlers["export:video:frame"]({ sender }, new Uint8Array(1), 0), /Invalid/);
await end(false);
await start();
await handlers["export:video:frame"]({ sender }, Buffer.from("89504e470d0a1a0a", "hex"), 0);
await assert.rejects(end(true), /encoder failed/);
assert.equal(copied, false);
assert.deepEqual(cleaned, ["tmp","tmp"]);
assert.equal(sender.listenerCount("destroyed"), 0);
console.log("Video timeline, frame selection and export cleanup passed.");
