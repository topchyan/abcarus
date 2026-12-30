// JSON boundary shared by score clients. No SVG coordinates or runtime objects.
export function buildPerformanceTimeline(notes) {
  const voices = new Set();
  const visits = new Map();
  const events = [];
  let durationMs = 0;
  for (const note of [...notes].sort((a, b) => a.startMs - b.startMs)) {
    const { startMs, endMs, voiceId, sourceOffset, pitch, measure = null, lyric = null } = note;
    if (!Number.isSafeInteger(startMs) || startMs < 0 || !Number.isSafeInteger(endMs) ||
        endMs <= startMs || !Number.isFinite(pitch) || typeof voiceId !== "string" ||
        (measure !== null && !Number.isSafeInteger(measure)) ||
        (lyric !== null && typeof lyric !== "string") ||
        !voiceId || !(sourceOffset === null || (Number.isSafeInteger(sourceOffset) && sourceOffset >= 0))) {
      throw new Error("Invalid performance note.");
    }
    voices.add(voiceId);
    durationMs = Math.max(durationMs, endMs);
    const symbolId = sourceOffset === null ? null : JSON.stringify([voiceId, sourceOffset]);
    let occurrence = null;
    if (symbolId !== null) {
      const last = visits.get(symbolId);
      occurrence = last?.startMs === startMs ? last.occurrence : (last?.occurrence || 0) + 1;
      visits.set(symbolId, { startMs, occurrence });
    }
    events.push({ startMs, endMs, voiceId, pitch, sourceOffset, symbolId, occurrence, measure, lyric });
  }
  return { version: 1, durationMs, voices: [...voices], events };
}
