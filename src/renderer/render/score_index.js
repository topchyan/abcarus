import { buildMeasureNavigationIndexFromAbc } from "../abc/measure_navigation_model.js";

// Shared, single-slot score index.
//
// The render pipeline parses the document to SVG; navigation ("Go to Measure")
// and focus playback need the measure starts of the same document and used to
// parse it again with abc2svg. Publishing the render parse here removes that
// second parse; when the texts differ (header prefix, `%%sep` stripping, drum
// neutralization) the cache simply misses and the caller parses as before.
function createScoreIndex() {
  let entry = null;

  function keyFor(text, offset) {
    return `${Number(offset) || 0}|||${String(text == null ? "" : text)}`;
  }

  function publish({ text = "", offset = 0, abc = null } = {}) {
    const index = buildMeasureNavigationIndexFromAbc({ text, offset, abc });
    if (!index) return null;
    entry = { key: keyFor(text, offset), index };
    return index;
  }

  function lookup(text, offset = 0) {
    if (!entry) return null;
    return entry.key === keyFor(text, offset) ? entry.index : null;
  }

  function clear() {
    entry = null;
  }

  function has(text, offset = 0) {
    return Boolean(entry) && entry.key === keyFor(text, offset);
  }

  return { publish, lookup, clear, has };
}

export { createScoreIndex };
