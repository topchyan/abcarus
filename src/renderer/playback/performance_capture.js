import { buildPerformanceTimeline } from "../../shared/performance_timeline.mjs";

// midigen calls play_next synchronously. Observe its actual traversal, including
// volta jumps and ties, rather than simulating a second performance.
export function generateMidi(win, performance) {
  const runtime = win.abc2svg;
  const play = runtime?.play_next;
  if (typeof play !== "function") return win.midigen();
  runtime.play_next = function (player) {
    // snd-1 expects this even though the bundled midigen omits it.
    player.v_vol = [];
    const run = player.note_run;
    if (performance) {
      player.tgen = Infinity;
      player.note_run = (po, symbol, pitch, time, duration, ...args) => {
        performance.note(symbol, pitch, time, duration);
        return run(po, symbol, pitch, time, duration, ...args);
      };
    }
    try {
      return play.call(runtime, player);
    } finally {
      player.note_run = run;
    }
  };
  try {
    win.midigen();
  } finally {
    runtime.play_next = play;
  }
}

export function createPerformanceCapture(prefixLength, sourceLength) {
  const measures = new WeakMap();
  const notes = [];
  return {
    index(first) {
      let measure = 1;
      for (let s = first; s; s = s.ts_next) {
        if (Number.isSafeInteger(s.bar_num)) measure = s.bar_num;
        measures.set(s, measure);
      }
    },
    note(symbol, pitch, time, duration) {
      const startMs = Math.round(time * 1000);
      const offset = symbol.istart - prefixLength;
      const lyric = symbol.a_ly?.[0]?.t;
      notes.push({
        measure: measures.get(symbol) ?? null,
        lyric: typeof lyric === "string" ? lyric : null,
        startMs, endMs: Math.max(startMs + 1, Math.round((time + duration) * 1000)),
        voiceId: String(symbol.p_v?.id ?? symbol.v), pitch,
        sourceOffset: offset >= 0 && offset < sourceLength ? offset : null,
      });
    },
    timeline: () => buildPerformanceTimeline(notes),
  };
}
