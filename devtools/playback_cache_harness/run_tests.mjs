#!/usr/bin/env node
// Playback preparation cache harness.
//
// Regression: the payload controller stored an eight-field cache key while the
// start controller compared a four-field key built from differently transformed
// text. `canReuse` was therefore always false and every Play re-parsed the tune.
// These tests pin the single-source-of-truth contract between
// `getPlaybackPayload()` (which stores the key) and `getPlaybackSourceKey()`
// (which is compared before Play), plus the reuse predicate itself.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { resolve } from "node:path";

async function importBundledModule(filePath) {
  const result = await build({
    entryPoints: [resolve(filePath)],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
  });
  const source = result.outputFiles[0].text;
  const encoded = Buffer.from(source, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

const { createPlaybackPayloadController } = await importBundledModule(
  "src/renderer/playback/playback_payload_controller.js",
);
const { createPlaybackTransportState } = await importBundledModule(
  "src/renderer/playback/playback_transport_state.js",
);
const { canReusePreparedPlayback } = await importBundledModule(
  "src/renderer/playback/playback_start_controller.js",
);

const HEADER = "X:1\nT:Tune\nM:4/4\nL:1/8\nK:C\n";
const BODY = "C D E F | G A B c |]\n";

function createHarness(overrides = {}) {
  const transport = createPlaybackTransportState();
  const state = {
    tuneText: HEADER + BODY,
    expandRepeats: false,
    chordPro: false,
    chordProFull: false,
    chordProBlocks: true,
    payloadMode: false,
    playbackPayloadView: false,
    selectionMode: false,
    scopedOptions: null,
    skipDrumsOnce: false,
    ...overrides,
  };
  const toasts = [];
  const controller = createPlaybackPayloadController({
    transport,
    selectionRuntime: {
      getScopedOptions: () => state.scopedOptions,
      getSkipDrumsOnce: () => state.skipDrumsOnce,
      isSelectionMode: () => state.selectionMode,
    },
    getEditorText: () => state.tuneText,
    getActiveEntryHeader: () => null,
    buildHeaderPrefix: (header) => {
      const text = String(header || "");
      return { text, offset: text.length };
    },
    countLinesForPrefix: (text) => String(text || "").split(/\r\n|\n|\r/).length,
    isChordProEnabled: () => state.chordPro,
    isChordProFullView: () => state.chordPro && state.chordProFull,
    chordProHasBlocks: () => state.chordProBlocks,
    isPayloadMode: () => state.payloadMode,
    isPlaybackPayloadView: () => state.playbackPayloadView,
    getExpandRepeats: () => state.expandRepeats,
    detectMeterMismatchInBarlines: () => null,
    detectRepeatMarkerAfterShortBar: () => null,
    neutralizeMidiDrumDirectivesForPlayback: (text) => text,
    assertCleanAbcText: () => {},
    showToast: (message) => toasts.push(message),
  });
  return { controller, transport, state, toasts };
}

function prepareKey(harness) {
  harness.controller.getPlaybackPayload();
  return harness.transport.lastPreparedPlaybackKey;
}

// Emulate the parts of a successful prepare that the reuse predicate checks.
function markPlaybackPrepared(harness) {
  harness.transport.player = { stop() {} };
  harness.transport.playbackState = { measures: [{}], symbols: [], startSymbol: {} };
}

// --- the core regression: stored key === compared key -----------------------
{
  const harness = createHarness();
  const stored = prepareKey(harness);
  assert.equal(typeof stored, "string");
  assert.ok(stored.length > 0, "prepare must store a cache key");
  assert.equal(
    harness.controller.getPlaybackSourceKey(),
    stored,
    "the key compared before Play must equal the key stored by prepare",
  );
  markPlaybackPrepared(harness);
  assert.ok(
    canReusePreparedPlayback(harness.transport, { sourceKey: harness.controller.getPlaybackSourceKey() }),
    "a prepared, unchanged tune must be reusable",
  );
}

// --- comparing the key must not overwrite the prepared key -----------------
{
  const harness = createHarness();
  const stored = prepareKey(harness);
  harness.controller.getPlaybackSourceKey();
  harness.controller.getPlaybackSourceKey();
  assert.equal(
    harness.transport.lastPreparedPlaybackKey,
    stored,
    "getPlaybackSourceKey() must be side-effect free",
  );
}

// --- editing the tune invalidates reuse -----------------------------------
{
  const harness = createHarness();
  const stored = prepareKey(harness);
  harness.state.tuneText = `${HEADER}C D E G | G A B c |]\n`;
  markPlaybackPrepared(harness);
  const nextKey = harness.controller.getPlaybackSourceKey();
  assert.notEqual(nextKey, stored, "edited source must produce a different key");
  assert.equal(
    canReusePreparedPlayback(harness.transport, { sourceKey: nextKey }),
    false,
    "edited source must not reuse the prepared playback",
  );
}

// --- settings and one-shot flags that change the payload change the key ----
for (const [name, mutate] of [
  ["expand repeats", (harness) => { harness.state.expandRepeats = true; }],
  ["native playbeats", (harness) => { harness.transport.nativePlaybeatsEligible = true; harness.transport.nativePlaybeatsRequestedMeasures = 2; }],
  ["skip gchords", (harness) => { harness.transport.playbackSkipGchordsOnce = true; }],
  ["skip drums", (harness) => { harness.state.skipDrumsOnce = true; }],
  ["ignore repeats", (harness) => { harness.transport.playbackIgnoreRepeatsOnce = true; }],
]) {
  const harness = createHarness();
  const storedBefore = prepareKey(harness);
  mutate(harness);
  const keyAfter = harness.controller.getPlaybackSourceKey();
  assert.notEqual(keyAfter, storedBefore, `${name} must invalidate the prepared key`);
  // The prepare path must store exactly the key the compare path computes while
  // that flag is active (otherwise the option would permanently disable reuse).
  const storedAfter = prepareKey(harness);
  assert.equal(
    keyAfter,
    storedAfter,
    `${name}: the key stored while preparing must match the compared key`,
  );
}

// --- the prepared payload itself is served from the cache ------------------
{
  const harness = createHarness();
  const first = harness.controller.getPlaybackPayload();
  assert.match(first.text, /C D E F/);
  const second = harness.controller.getPlaybackPayload();
  assert.equal(second.text, first.text, "unchanged source must reuse the cached payload");
  assert.equal(second.offset, first.offset);
  assert.equal(harness.toasts.length, 0);
}

// --- selection playback never reuses the tune-level preparation -----------
{
  const harness = createHarness();
  prepareKey(harness);
  harness.state.selectionMode = true;
  harness.transport.playbackRange = {
    startOffset: harness.state.tuneText.indexOf("G A"),
    endOffset: harness.state.tuneText.length,
    origin: "selection",
  };
  harness.controller.getPlaybackPayload();
  assert.equal(
    harness.transport.lastPreparedPlaybackKey,
    null,
    "selection playback must clear the prepared key",
  );
  assert.equal(
    canReusePreparedPlayback(harness.transport, { sourceKey: "anything" }),
    false,
  );
}

// --- payload mode keeps the same contract ---------------------------------
{
  const harness = createHarness({ payloadMode: true });
  const stored = prepareKey(harness);
  harness.controller.getPlaybackSourceKey();
  assert.equal(
    harness.controller.getPlaybackSourceKey(),
    stored,
    "payload mode must compare the key it stored",
  );
}

// --- ChordPro states get distinct, stable keys ----------------------------
{
  const full = createHarness({ chordPro: true, chordProFull: true });
  const empty = createHarness({ chordPro: true, chordProBlocks: false });
  assert.equal(full.controller.getPlaybackSourceKey(), "chordpro-full");
  assert.equal(empty.controller.getPlaybackSourceKey(), "chordpro-empty");
  assert.notEqual(
    full.controller.getPlaybackSourceKey(),
    empty.controller.getPlaybackSourceKey(),
  );
}

// --- reuse predicate guards ----------------------------------------------
{
  const transport = createPlaybackTransportState();
  transport.player = { stop() {} };
  transport.playbackState = { measures: [{}], symbols: [] };
  transport.lastPreparedPlaybackKey = "key";
  assert.equal(canReusePreparedPlayback(transport, { sourceKey: "key" }), true);
  assert.equal(
    canReusePreparedPlayback(transport, { sourceKey: "key", scopedMode: true }),
    false,
    "scoped (AB) playback must not reuse",
  );
  assert.equal(canReusePreparedPlayback(transport, { sourceKey: "other" }), false);
  assert.equal(canReusePreparedPlayback(transport, { sourceKey: null }), false);

  transport.playbackNeedsReprepare = true;
  assert.equal(
    canReusePreparedPlayback(transport, { sourceKey: "key" }),
    false,
    "an explicit reprepare request must win over a matching key",
  );
  transport.playbackNeedsReprepare = false;

  transport.lastPlaybackHasParts = true;
  assert.equal(canReusePreparedPlayback(transport, { sourceKey: "key" }), false);
  transport.lastPlaybackHasParts = false;

  transport.playbackState = null;
  assert.equal(canReusePreparedPlayback(transport, { sourceKey: "key" }), false);
  transport.playbackState = { measures: [{}] };

  transport.player = null;
  assert.equal(
    canReusePreparedPlayback(transport, { sourceKey: "key" }),
    false,
    "without a player there is nothing to reuse",
  );
}

// eslint-disable-next-line no-console
console.log("playback cache harness: all tests passed");
