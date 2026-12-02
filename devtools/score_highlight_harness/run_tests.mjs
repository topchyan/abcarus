#!/usr/bin/env node
// Score highlight index harness.
//
// The follow highlight now resolves bars/notes from a per-render geometry index
// (binary search over y-sorted rects + monotonic [start, stop) ranges instead of
// querySelectorAll over the whole SVG). These tests pin the lookup results, the
// cache invalidation and the fallback used when bar ranges are not monotonic.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const source = await readFile(resolve("src/renderer/render/score_highlight_controller.js"), "utf8");
const encoded = Buffer.from(source, "utf8").toString("base64");
const { createScoreHighlightController } = await import(`data:text/javascript;base64,${encoded}`);

function createClassList(initial) {
  const classes = new Set(
    String(initial || "")
      .split(" ")
      .filter(Boolean),
  );
  return {
    add: (name) => classes.add(name),
    remove: (name) => classes.delete(name),
    contains: (name) => classes.has(name),
    toArray: () => Array.from(classes),
    [Symbol.iterator]: () => classes[Symbol.iterator](),
  };
}

const DEFAULT_SVG = {};

function createRectEl({ x, y, width, height, start, end, cls, svg = DEFAULT_SVG }) {
  const attributes = {
    x: String(x),
    y: String(y),
    width: String(width),
    height: String(height),
  };
  if (start != null) attributes["data-start"] = String(start);
  if (end != null) attributes["data-end"] = String(end);
  return {
    attributes,
    dataset: {
      start: start == null ? undefined : String(start),
      end: end == null ? undefined : String(end),
    },
    classList: createClassList(cls),
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null;
    },
    ownerSVGElement: svg,
  };
}

function createOut({ notes, bars }) {
  const counts = Object.create(null);
  return {
    counts,
    querySelectorAll(selector) {
      counts[selector] = (counts[selector] || 0) + 1;
      if (selector === ".note-hl") return notes.slice();
      if (selector === ".bar-hl") return bars.slice();
      return [];
    },
  };
}

function makeControllerFor({ notes, bars, editorText = "X:1\nK:C\nC D E F |\n", measureRange }) {
  const out = createOut({ notes, bars });
  const controller = createScoreHighlightController({
    documentRef: null,
    getOutElement: () => out,
    getRenderPane: () => ({ scrollTop: 0, clientHeight: 100, getBoundingClientRect: () => ({ top: 0 }) }),
    getEditorView: () => ({ state: { doc: { toString: () => editorText } } }),
    findMeasureRangeAt: () => measureRange,
    mapEditorOffsetToRenderIdx: (value) => value,
  });
  return { controller, out };
}

// --- notes carry their render index in the class name ------------------------
function notesRow({ count, y, height, startIdx = 0 }) {
  return Array.from({ length: count }, (_, i) =>
    createRectEl({
      x: 10 + i * 20,
      y,
      width: 10,
      height,
      start: startIdx + i * 10,
      end: startIdx + i * 10 + 10,
      cls: `note-hl _${startIdx + i * 10}_`,
    }),
  );
}

// --- nearest bar: same line wins over a closer bar on another line ----------
{
  const notes = notesRow({ count: 4, y: 100, height: 10 });
  const bars = [
    createRectEl({ x: 5, y: 0, width: 4, height: 40, start: 0, end: 10, cls: "bar-hl" }),
    createRectEl({ x: 100, y: 100, width: 4, height: 40, start: 10, end: 20, cls: "bar-hl" }),
    createRectEl({ x: 200, y: 100, width: 4, height: 40, start: 20, end: 30, cls: "bar-hl" }),
    createRectEl({ x: 300, y: 200, width: 4, height: 40, start: 30, end: 40, cls: "bar-hl" }),
  ];
  const { controller, out } = makeControllerFor({ notes, bars });
  for (let i = 0; i < 10; i += 1) controller.findNearestBarElForNote(notes[i % notes.length]);
  assert.ok(
    (out.counts[".bar-hl"] || 0) <= 1,
    `bar lookups must reuse the render geometry index (saw ${out.counts[".bar-hl"]} scans)`,
  );
  const nearest = controller.findNearestBarElForNote(notes[2]);
  assert.ok(nearest, "nearest bar must be found");
  assert.equal(nearest.dataset.start, "10", "nearest bar must be on the note's own line and closest in x");
}

// --- band lookup must not cross lines --------------------------------------
{
  const top = notesRow({ count: 6, y: 40, height: 10 });
  const bottom = notesRow({ count: 6, y: 400, height: 10, startIdx: 100 });
  const bars = [
    createRectEl({ x: 12, y: 40, width: 4, height: 60, start: 0, end: 30, cls: "bar-hl" }),
    createRectEl({ x: 400, y: 400, width: 4, height: 60, start: 100, end: 130, cls: "bar-hl" }),
  ];
  const { controller } = makeControllerFor({ notes: [...top, ...bottom], bars });
  const nearest = controller.findNearestBarElForNote(bottom[0]);
  assert.ok(nearest, "nearest bar must be found for the lower line");
  assert.equal(nearest.dataset.start, "100", "a note on the lower line must not pick a bar from the upper line");
}

// --- geometry lookups stay inside the note's own SVG -----------------------
{
  const svgA = {};
  const svgB = {};
  const noteA = createRectEl({ x: 10, y: 100, width: 10, height: 10, start: 0, end: 10, cls: "note-hl _0_", svg: svgA });
  const noteB = createRectEl({ x: 10, y: 100, width: 10, height: 10, start: 20, end: 30, cls: "note-hl _20_", svg: svgB });
  const barA = createRectEl({ x: 5, y: 100, width: 4, height: 40, start: 0, end: 10, cls: "bar-hl", svg: svgA });
  const barB = createRectEl({ x: 5, y: 100, width: 4, height: 40, start: 20, end: 30, cls: "bar-hl", svg: svgB });
  const { controller } = makeControllerFor({ notes: [noteA, noteB], bars: [barA, barB] });
  assert.equal(controller.findNearestBarElForNote(noteA).dataset.start, "0", "must stay in SVG A");
  assert.equal(controller.findNearestBarElForNote(noteB).dataset.start, "20", "must stay in SVG B");
}

// --- follow bar by editor offset uses the monotonic range slice ------------
{
  const barCount = 200;
  const notes = [];
  const bars = [];
  for (let i = 0; i < barCount; i += 1) {
    const y = 100 + Math.floor(i / 8) * 60;
    const x = 10 + (i % 8) * 40;
    bars.push(createRectEl({ x, y, width: 6, height: 40, start: i * 20, end: i * 20 + 20, cls: "bar-hl" }));
  }
  const { controller } = makeControllerFor({
    notes,
    bars,
    measureRange: { start: 25, end: 35 },
  });
  const hit = controller.highlightSvgFollowBarAtEditorOffset(25);
  assert.ok(hit, "a bar overlapping the measure must be found");
  assert.equal(hit.dataset.start, "20", "must select the bar containing the measure start");
  assert.ok(hit.classList.contains("svg-follow-bar"), "selected bar must be highlighted");

  const none = makeControllerFor({ notes, bars, measureRange: { start: 5020, end: 5030 } }).controller;
  assert.equal(none.highlightSvgFollowBarAtEditorOffset(5020), false, "no bar means no highlight");
}

// --- non-monotonic ranges fall back to the exact filter --------------------
{
  const bars = [
    createRectEl({ x: 10, y: 100, width: 6, height: 40, start: 100, end: 120, cls: "bar-hl" }),
    createRectEl({ x: 60, y: 100, width: 6, height: 40, start: 40, end: 60, cls: "bar-hl" }),
    createRectEl({ x: 110, y: 100, width: 6, height: 40, start: 0, end: 20, cls: "bar-hl" }),
  ];
  const { controller } = makeControllerFor({ notes: [], bars, measureRange: { start: 45, end: 50 } });
  const hit = controller.highlightSvgFollowBarAtEditorOffset(45);
  assert.ok(hit, "fallback path must still find the overlapping bar");
  assert.equal(hit.dataset.start, "40", "fallback must return the exact overlapping bar");
}

// --- cache invalidation picks up a re-rendered SVG ------------------------
{
  const notes = notesRow({ count: 3, y: 100, height: 10 });
  const bars = [createRectEl({ x: 10, y: 100, width: 6, height: 40, start: 0, end: 30, cls: "bar-hl" })];
  const out = createOut({ notes, bars });
  const controller = createScoreHighlightController({
    documentRef: null,
    getOutElement: () => out,
    getRenderPane: () => ({ scrollTop: 0, clientHeight: 100, getBoundingClientRect: () => ({ top: 0 }) }),
    getEditorView: () => ({ state: { doc: { toString: () => "X:1\nK:C\n" } } }),
    findMeasureRangeAt: () => ({ start: 0, end: 10 }),
    mapEditorOffsetToRenderIdx: (value) => value,
  });
  assert.ok(controller.findNearestBarElForNote(notes[0]), "initial render must resolve the bar");
  out.querySelectorAll = (selector) => (selector === ".bar-hl" ? [] : notes.slice());
  assert.ok(
    controller.findNearestBarElForNote(notes[0]),
    "the geometry snapshot must stay cached for the current render",
  );
  controller.invalidateNoteHighlightIndexCache();
  assert.equal(controller.findNearestBarElForNote(notes[0]), null, "cache must be rebuilt from the new DOM");
}

// eslint-disable-next-line no-console
console.log("score highlight harness: all tests passed");
