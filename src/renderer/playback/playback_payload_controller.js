import {
  buildIsolatedSelectionPlaybackText,
  stripGchordDirectives,
  stripRepeatsLengthSafe,
} from "./selection_playback_model.js";
import {
  expandRepeatsForPlayback,
} from "./repeat_expansion_model.js";
import {
  detectKeyFieldNotLastBeforeBody,
  injectGchordOn,
  normalizeBlankLinesForPlayback,
  normalizeDollarLineBreaksForPlayback,
  normalizeReadableMidiDrumsForPlayback,
  sanitizeAbcForPlayback,
} from "./playback_payload_model.js";
import { composeHeaderPrefixPayload } from "../abc/header_prefix_model.js";
import { configureNativePlaybeats } from "./count_in_model.js";

function createPlaybackPayloadController({
  transport,
  selectionRuntime,
  getEditorText,
  getActiveEntryHeader,
  buildHeaderPrefix,
  countLinesForPrefix,
  isChordProEnabled,
  isChordProFullView,
  chordProHasBlocks,
  isPayloadMode,
  isPlaybackPayloadView,
  getExpandRepeats,
  detectMeterMismatchInBarlines,
  detectRepeatMarkerAfterShortBar,
  neutralizeMidiDrumDirectivesForPlayback,
  assertCleanAbcText,
  showToast,
} = {}) {
  let lastMeterMismatchToastKey = null;
  let lastRepeatShortBarToastKey = null;

  function isChordProActive() {
    return typeof isChordProEnabled === "function" && isChordProEnabled();
  }

  function getNativePlaybeatsCacheKey() {
    return transport.nativePlaybeatsEligible
      ? `playbeats:${Number(transport.nativePlaybeatsRequestedMeasures) || 0}`
      : "playbeats:off";
  }

  function getPlaybackFlags() {
    const scopedOptions = selectionRuntime.getScopedOptions();
    return {
      skipDrums: Boolean(selectionRuntime.getSkipDrumsOnce())
        || (scopedOptions ? !Boolean(scopedOptions.allowMidiDrums) : false),
      skipGchords: transport.playbackSkipGchordsOnce === true
        || (scopedOptions ? Boolean(scopedOptions.muteGchords) : false),
      ignoreRepeats: transport.playbackIgnoreRepeatsOnce === true,
    };
  }

  function payloadModeKey(tuneText) {
    const repeatsFlag = getExpandRepeats() ? "exp:on" : "exp:off";
    return `payload|||${String(tuneText || "")}|||0|||${repeatsFlag}`;
  }

  // Single source of truth for the text that is about to be played and for the
  // key attached to it. The payload controller used to store an eight-field key
  // while the start controller compared a four-field key built from sanitized
  // text, so `canReuse` was always false and every Play re-parsed the tune.
  function buildPlaybackDocument() {
    const tuneText = getEditorText();
    const flags = getPlaybackFlags();
    const expandRepeats = getExpandRepeats();
    const prefixPayload = buildHeaderPrefix(isChordProActive() ? "" : getActiveEntryHeader(), false, tuneText);
    const composedText = composeHeaderPrefixPayload(prefixPayload, tuneText);
    const injected = flags.skipGchords
      ? { changed: false, text: composedText, offsetDelta: 0 }
      : injectGchordOn(composedText, prefixPayload.offset || 0);
    const previewText = normalizeReadableMidiDrumsForPlayback(
      normalizeBlankLinesForPlayback(
        normalizeDollarLineBreaksForPlayback(injected && injected.changed ? injected.text : composedText)
      )
    );
    const nativePlaybeatsKey = getNativePlaybeatsCacheKey();
    const key = [
      previewText,
      prefixPayload.offset || 0,
      expandRepeats ? "exp:on" : "exp:off",
      "drums:native",
      flags.skipDrums ? "skipdrums:on" : "skipdrums:off",
      flags.skipGchords ? "gchords:off" : "gchords:on",
      flags.ignoreRepeats ? "ignore:on" : "ignore:off",
      nativePlaybeatsKey,
    ].join("|||");
    return {
      key,
      text: previewText,
      offset: prefixPayload.offset || 0,
      prefixPayload,
      expandRepeats,
      skipDrums: flags.skipDrums,
      skipGchords: flags.skipGchords,
      ignoreRepeats: flags.ignoreRepeats,
      nativePlaybeatsKey,
    };
  }

  function getPlaybackSourceKey() {
    if (isChordProActive() && isChordProFullView()) return "chordpro-full";
    if (isChordProActive() && !chordProHasBlocks()) return "chordpro-empty";
    if (isPayloadMode()) {
      const tuneText = getEditorText();
      if (isPlaybackPayloadView()) {
        const repeatsFlag = getExpandRepeats() ? "exp:on" : "exp:off";
        return `payloadFinal|||${String(tuneText || "")}|||0|||${repeatsFlag}`;
      }
      return payloadModeKey(tuneText);
    }
    return buildPlaybackDocument().key;
  }

  function getPlaybackPayload() {
    if (isChordProActive() && isChordProFullView()) {
      return { text: "", offset: 0, lineOffset: 0, empty: true };
    }
    if (isChordProActive() && !chordProHasBlocks()) {
      return { text: "", offset: 0, lineOffset: 0, empty: true };
    }
    const tuneText = getEditorText();
    const lineOffsetBase = isChordProActive() ? 0 : null;
    const { skipDrums, skipGchords, ignoreRepeats } = getPlaybackFlags();

    if (isPayloadMode()) {
      if (isPlaybackPayloadView()) {
        return { text: String(tuneText || ""), offset: 0 };
      }
      const offset = 0;
      const expandRepeats = getExpandRepeats();
      const sourceKey = payloadModeKey(tuneText);
      const cached = transport.getCachedPayload(sourceKey);
      if (cached) return { text: cached.text, offset: cached.offset };

      transport.resetPayloadDiagnostics();
      let payload = { text: String(tuneText || ""), offset };
      payload = { text: normalizeDollarLineBreaksForPlayback(payload.text), offset: payload.offset };
      payload = { text: normalizeBlankLinesForPlayback(payload.text), offset: payload.offset };
      payload = { text: normalizeReadableMidiDrumsForPlayback(payload.text), offset: payload.offset };
      let workingText = payload.text;
      if (ignoreRepeats) workingText = stripRepeatsLengthSafe(workingText);
      const sanitized = sanitizeAbcForPlayback(workingText);
      transport.setSanitizeWarnings(sanitized.warnings);
      payload = { text: sanitized.text, offset: payload.offset };
      if (expandRepeats) payload = { text: expandRepeatsForPlayback(payload.text), offset: payload.offset };

      transport.storePayloadCache(sourceKey, payload);
      assertCleanAbcText(payload.text, "playback payload");
      return payload;
    }

    if (selectionRuntime.isSelectionMode()) {
      const range = transport.playbackRange || {};
      const isolated = buildIsolatedSelectionPlaybackText(tuneText, range.startOffset, range.endOffset);
      // buildHeaderPrefix may carry a rewritten tuneText in its result. It must
      // receive the isolated body, otherwise composeHeaderPrefixPayload restores
      // the original full tune and defeats selection playback entirely.
      const prefixPayload = buildHeaderPrefix(isChordProActive() ? "" : getActiveEntryHeader(), false, isolated.text);
      const baseText = composeHeaderPrefixPayload(prefixPayload, isolated.text);
      const injected = skipGchords
        ? { text: baseText, changed: false, offsetDelta: 0 }
        : injectGchordOn(baseText, prefixPayload.offset || 0);
      const text = injected.changed ? injected.text : baseText;
      const lineOffset = isChordProActive() ? countLinesForPrefix(prefixPayload.text) + (lineOffsetBase || 0) : null;
      transport.setPayloadMeta();
      transport.clearPreparedPlaybackKey();
      return {
        text,
        offset: (prefixPayload.offset || 0) + isolated.offset + (injected.offsetDelta || 0),
        lineOffset,
      };
    }

    const document = buildPlaybackDocument();
    const prefixPayload = document.prefixPayload;
    const sourceKey = document.key;
    const lineOffset = isChordProActive() ? countLinesForPrefix(prefixPayload.text) + (lineOffsetBase || 0) : null;
    const cached = transport.getCachedPayload(sourceKey);
    if (cached) {
      return {
        text: cached.text,
        offset: cached.offset,
        lineOffset,
        nativePlaybeats: cached.meta && cached.meta.nativePlaybeats,
      };
    }

    let payload = {
      text: composeHeaderPrefixPayload(prefixPayload, tuneText),
      offset: prefixPayload.offset || 0,
    };
    const gchordInjected = injectGchordOn(payload.text, prefixPayload.offset || 0);
    if (gchordInjected.changed) {
      payload = {
        text: gchordInjected.text,
        offset: (payload.offset || 0) + (gchordInjected.offsetDelta || 0),
      };
    }
    payload = { text: normalizeDollarLineBreaksForPlayback(payload.text), offset: payload.offset };
    payload = { text: normalizeBlankLinesForPlayback(payload.text), offset: payload.offset };
    payload = { text: normalizeReadableMidiDrumsForPlayback(payload.text), offset: payload.offset };
    const sanitized = sanitizeAbcForPlayback(payload.text);
    transport.setSanitizeWarnings(sanitized.warnings);
    payload = { text: sanitized.text, offset: payload.offset };

    transport.recordKeyOrderWarning(detectKeyFieldNotLastBeforeBody(payload.text));

    const meterWarn = detectMeterMismatchInBarlines(payload.text);
    transport.recordMeterMismatchWarning(meterWarn);
    if (meterWarn && lastMeterMismatchToastKey !== sourceKey) {
      showToast(`Meter mismatch: ${meterWarn.detail}`, { level: "warn", durationMs: 5200 });
      lastMeterMismatchToastKey = sourceKey;
    }
    const repeatShortBarWarn = detectRepeatMarkerAfterShortBar(payload.text);
    transport.recordRepeatShortBarWarning(repeatShortBarWarn);
    if (repeatShortBarWarn && lastRepeatShortBarToastKey !== sourceKey) {
      showToast(`Repeat may be wrong: ${repeatShortBarWarn.detail}`, { level: "warn", durationMs: 5600 });
      lastRepeatShortBarToastKey = sourceKey;
    }

    if (skipGchords) payload = { text: stripGchordDirectives(payload.text), offset: payload.offset };
    transport.setPayloadMeta();
    if (skipDrums) payload = { text: neutralizeMidiDrumDirectivesForPlayback(payload.text), offset: payload.offset };
    if (ignoreRepeats) payload = { text: stripRepeatsLengthSafe(payload.text), offset: payload.offset };
    if (document.expandRepeats) payload = { text: expandRepeatsForPlayback(payload.text), offset: payload.offset };
    const nativePlaybeats = configureNativePlaybeats(payload.text, {
      enabled: transport.nativePlaybeatsEligible,
      measures: transport.nativePlaybeatsRequestedMeasures,
    });
    payload = {
      text: nativePlaybeats.text,
      offset: (payload.offset || 0) + nativePlaybeats.insertedLength,
    };
    transport.storePayloadCache(sourceKey, payload, {
      drumInsertAtLine: null,
      drumLineCount: 0,
      nativePlaybeats,
    });
    assertCleanAbcText(payload.text, "playback payload");
    return { ...payload, lineOffset, nativePlaybeats };
  }

  return {
    getPlaybackPayload,
    getPlaybackSourceKey,
  };
}

export {
  createPlaybackPayloadController,
};
