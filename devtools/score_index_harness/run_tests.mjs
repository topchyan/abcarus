#!/usr/bin/env node
// Shared score index harness.
//
// The render pipeline parses a document with abc2svg; navigation ("Go to
// Measure") and focus playback need the measure starts of the same document and
// used to parse it again. This pins the contract: a render-mode parse published
// into the index yields the same measure data as a nav-mode parse, the nav
// controller reuses it without constructing another Abc, and it falls back to
// one parse (cached and published) when the texts differ.
import assert from "node:assert/strict";
import { build as esbuild } from "esbuild";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import vm from "node:vm";

async function importBundled(filePath) {
  const result = await esbuild({
    entryPoints: [resolve(filePath)],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
  });
  const encoded = Buffer.from(result.outputFiles[0].text, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

const { createScoreIndex } = await importBundled("src/renderer/render/score_index.js");
const { createMeasureNavigationController } = await importBundled(
  "src/renderer/app/navigation/measure_navigation_controller.js",
);
const model = await importBundled("src/renderer/abc/measure_navigation_model.js");

const abc2svgSource = await readFile(resolve("third_party/abc2svg/abc2svg-1.js"), "utf8");

function createSandbox() {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    navigator: { userAgent: "" },
    alert() {},
    prompt() { return null; },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    exports: {},
    module: { exports: {} },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(abc2svgSource, sandbox, { filename: "abc2svg-1.js" });
  return sandbox;
}

const sandbox = createSandbox();
const Abc = sandbox.abc2svg.Abc;
const user = { img_out() {}, err() {}, errmsg() {} };
const TUNE = [
  "X:1",
  "T:Reuse",
  "M:4/4",
  "L:1/8",
  "K:C",
  "[P:A] |: C D E F | G A B c :| [P:B] C2 D2 | E2 F2 |]",
  "",
].join("\n");
const OTHER_TUNE = ["X:1", "T:Other", "M:3/4", "L:1/8", "K:G", "G A B | c d e |", ""].join("\n");

// --- render parse -> published index matches a nav-mode parse --------------
{
  const scoreIndex = createScoreIndex();
  const renderAbc = new Abc(user);
  renderAbc.tosvg("out", TUNE);
  const published = scoreIndex.publish({ text: TUNE, offset: 0, abc: renderAbc });
  assert.ok(published, "the render parse must produce an index");
  assert.ok(published.istarts.length >= 4, "the index must contain measure starts");

  const navAbc = new Abc(user);
  navAbc.tosvg("nav_measures", TUNE);
  const navIndex = model.buildMeasureNavigationIndexFromAbc({ text: TUNE, offset: 0, abc: navAbc });
  assert.deepEqual(published.istarts, navIndex.istarts, "render and nav parses must agree on measure starts");
  assert.deepEqual(
    [...published.byNumber.entries()],
    [...navIndex.byNumber.entries()],
    "render and nav parses must agree on measure numbers",
  );
  assert.equal(published.anchor, navIndex.anchor, "anchor must match");

  assert.equal(scoreIndex.lookup(TUNE, 0), published, "lookup by the same text/offset must hit");
  assert.equal(scoreIndex.lookup(TUNE, 10), null, "a different offset must miss");
  assert.equal(scoreIndex.lookup(`${TUNE}%`, 0), null, "a different text must miss");
  assert.equal(scoreIndex.lookup("", 0), null, "an empty text must miss");
  assert.equal(scoreIndex.publish({ text: TUNE, offset: 0, abc: {} }), null, "an abc without tunes must not be published");
  assert.equal(scoreIndex.lookup(TUNE, 0), published, "a failed publish must keep the previous index");
}

// --- navigation reuses the published index without parsing again -----------
{
  const scoreIndex = createScoreIndex();
  const renderAbc = new Abc(user);
  renderAbc.tosvg("out", TUNE);
  scoreIndex.publish({ text: TUNE, offset: 0, abc: renderAbc });

  let constructions = 0;
  const controller = createMeasureNavigationController({
    getEditorView: () => ({ state: { selection: { main: { anchor: 0 } } } }),
    getEditorText: () => TUNE,
    getRenderPayload: () => ({ text: TUNE, offset: 0 }),
    getAbcCtor: () => {
      constructions += 1;
      return Abc;
    },
    scoreIndex,
  });
  const index = controller.getRenderMeasureIndex();
  assert.ok(index, "the measure index must be available");
  assert.equal(constructions, 0, "navigation must reuse the render parse instead of parsing again");
  assert.ok(index.istarts.length >= 4, "reused index must carry measure starts");

  const cached = controller.getRenderMeasureIndex();
  assert.equal(cached, index, "the controller cache must return the same object");
  assert.equal(constructions, 0, "a repeat call must not parse");
}

// --- a different document parses once, then caches and publishes -----------
{
  const scoreIndex = createScoreIndex();
  let constructions = 0;
  const controller = createMeasureNavigationController({
    getEditorView: () => ({ state: { selection: { main: { anchor: 0 } } } }),
    getEditorText: () => OTHER_TUNE,
    getRenderPayload: () => ({ text: OTHER_TUNE, offset: 0 }),
    getAbcCtor: () => {
      constructions += 1;
      return Abc;
    },
    scoreIndex,
  });
  const first = controller.getRenderMeasureIndex();
  assert.ok(first, "a document without a published index must still resolve");
  assert.equal(constructions, 1, "exactly one parse for a document the index does not know");
  assert.ok(scoreIndex.lookup(OTHER_TUNE, 0), "the nav parse must be published for later reuse");
  controller.getRenderMeasureIndex();
  assert.equal(constructions, 1, "subsequent calls must use the controller cache");

  // A second controller for the same document (e.g. after a re-render) reuses
  // the published index instead of parsing again.
  let secondConstructions = 0;
  const second = createMeasureNavigationController({
    getEditorView: () => ({ state: { selection: { main: { anchor: 0 } } } }),
    getEditorText: () => OTHER_TUNE,
    getRenderPayload: () => ({ text: OTHER_TUNE, offset: 0 }),
    getAbcCtor: () => {
      secondConstructions += 1;
      return Abc;
    },
    scoreIndex,
  });
  assert.ok(second.getRenderMeasureIndex(), "the second controller must resolve the index");
  assert.equal(secondConstructions, 0, "the second controller must reuse the published index");
}

// --- index invalidates when the document changes --------------------------
{
  const scoreIndex = createScoreIndex();
  const abc = new Abc(user);
  abc.tosvg("out", TUNE);
  scoreIndex.publish({ text: TUNE, offset: 0, abc });
  assert.ok(scoreIndex.has(TUNE, 0), "index must report the current document");
  scoreIndex.clear();
  assert.equal(scoreIndex.has(TUNE, 0), false, "clear must drop the index");
  assert.equal(scoreIndex.lookup(TUNE, 0), null, "clear must drop the lookup");
}

// eslint-disable-next-line no-console
console.log("score index harness: all tests passed");
