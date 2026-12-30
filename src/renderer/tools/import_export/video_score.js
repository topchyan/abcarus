import { createPerformanceCapture } from "../../playback/performance_capture.js";

export function createVideoScore(text) {
  const prefix = "%%fullsvg video\n";
  const systems = [];
  const anchors = new Map();
  const capture = createPerformanceCapture(prefix.length, text.length);
  let bars = [];
  let boxes = [];
  let title = "";
  return {
    capture,
    // Standalone SVG images need the embedded font, not a local font URL.
    text: prefix + text.replace(/^\s*%%(?:musicfont|fullsvg)\b[^\n]*/gm, s => s.replace(/[^\n]/g, " ")),
    annotate(abc, type, start, _end, x, y, width, height, symbol) {
      const scale = abc.cfmt().scale;
      if (type === "bar") bars.push(abc.ax(symbol.x) * scale);
      if (type !== "note" && type !== "grace") return;
      boxes.push({
        offset: start - prefix.length, x: abc.ax(x) * scale, y: abc.ay(y) * scale,
        width: width * scale, height: abc.ah(height) * scale,
      });
    },
    image(svg) {
      if (!svg.startsWith("<svg")) return;
      if (boxes.length) {
        const system = systems.length;
        systems.push({ svg, bars: bars.sort((a, b) => a - b) });
        for (const box of boxes) anchors.set(box.offset, { ...box, system });
      }
      boxes = [];
      bars = [];
    },
    prepare(tunes) {
      if (tunes.length !== 1) throw new Error("Select one tune for video export.");
      capture.index(tunes[0][0]);
      title = String(tunes[0][2].T || "").split("\n")[0];
      // midigen's text meta events use single-byte characters and lengths.
      tunes[0][2].T = "";
    },
    finish(midi) {
      // midigen writes millisecond deltas at 120 bpm. 500 ticks/quarter
      // gives exactly 1000 ticks/s. Leave standalone MIDI/MP3 files alone.
      if (midi[12] !== 1 || midi[13] !== 224) throw new Error("Unexpected MIDI time division.");
      midi[13] = 244;
      const timeline = capture.timeline();
      if (!timeline.events.some(e => anchors.has(e.sourceOffset))) {
        throw new Error("No playable notes with visible notation.");
      }
      return { midi, timeline, systems, anchors, title };
    },
  };
}
