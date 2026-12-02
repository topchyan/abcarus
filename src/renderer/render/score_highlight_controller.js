function createScoreHighlightController({
  documentRef,
  getOutElement,
  getRenderPane,
  getEditorView,
  clampNumber,
  getFollowPlayheadPad,
  getFollowPlayheadWidth,
  getFollowPlayheadShift,
  findMeasureRangeAt,
  mapEditorOffsetToRenderIdx,
  requestAnimationFrameRef = (callback) => requestAnimationFrame(callback),
  cancelAnimationFrameRef = (id) => cancelAnimationFrame(id),
  getFollowEnabled = () => false,
  isRawMode = () => false,
  isPlaying = () => false,
  shouldRevealCursorInScore = () => false,
  resolveEditorMeasureRangeForScore = () => null,
  scrollToNote = () => {},
} = {}) {
  let lastSvgFollowBarEls = [];
  let lastSvgFollowMeasureEls = [];
  let lastSvgPlayheadEl = null;
  let lastSvgPlayheadSvg = null;
  let lastNoteSelection = [];
  let noteHighlightIndexCache = null;
  let pendingCursorNoteHighlightRaf = null;
  let pendingCursorNoteHighlightIdx = null;
  let pendingCursorScoreRevealRaf = null;
  let pendingCursorScoreRevealIdx = null;

  function clearSvgFollowBarHighlight() {
    for (const el of lastSvgFollowBarEls) {
      try { el.classList.remove("svg-follow-bar"); } catch {}
    }
    lastSvgFollowBarEls = [];
  }

  function clearSvgFollowMeasureHighlight() {
    for (const el of lastSvgFollowMeasureEls) {
      try { el.remove(); } catch {}
    }
    lastSvgFollowMeasureEls = [];
  }

  function clearSvgPlayhead() {
    if (lastSvgPlayheadEl) {
      try { lastSvgPlayheadEl.remove(); } catch {}
    }
    const out = getOutElement();
    if (out) {
      try {
        const leftovers = out.querySelectorAll(".svg-playhead-line");
        leftovers.forEach((el) => {
          try { el.remove(); } catch {}
        });
      } catch {}
    }
    lastSvgPlayheadEl = null;
    lastSvgPlayheadSvg = null;
  }

  function getSvgPlayheadElement() {
    return lastSvgPlayheadEl || null;
  }

  function getOrCreateSvgOverlayHost(svg, parentEl) {
    if (!svg) return null;
    const hostParent = (parentEl && parentEl.nodeType === 1 && svg.contains(parentEl)) ? parentEl : svg;
    const existing = Array.from(hostParent.children || []).find((el) => {
      try { return el && el.matches && el.matches("g.abcarus-svg-overlays"); } catch { return false; }
    });
    if (existing) return existing;
    const g = documentRef.createElementNS("http://www.w3.org/2000/svg", "g");
    g.setAttribute("class", "abcarus-svg-overlays");
    try {
      hostParent.insertBefore(g, hostParent.firstChild || null);
    } catch {
      try { hostParent.appendChild(g); } catch {}
    }
    return g;
  }

  function getRectAttr(el, name) {
    const v = Number(el && typeof el.getAttribute === "function" ? el.getAttribute(name) : NaN);
    return Number.isFinite(v) ? v : null;
  }

  function findNearestBarElForNote(noteEl) {
    if (!noteEl || !getOutElement()) return null;
    if (!noteEl.ownerSVGElement) return null;
    const nx = getRectAttr(noteEl, "x");
    const ny = getRectAttr(noteEl, "y");
    const nh = getRectAttr(noteEl, "height");
    if (nx == null || ny == null || nh == null) return null;
    const noteTop = ny;
    const noteBottom = ny + nh;
    const noteX = nx + (getRectAttr(noteEl, "width") || 0) * 0.5;

    let best = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const rect of getBarRectsInBand(noteTop, noteBottom, noteEl.ownerSVGElement)) {
      const barX = rect.w > 0 ? (rect.x + rect.w / 2) : rect.x;
      const dx = Math.abs(barX - noteX);
      const dy = Math.abs(rect.y - noteTop);
      const score = dx + dy * 0.25;
      if (score < bestScore) {
        bestScore = score;
        best = rect.el;
      }
    }
    return best;
  }

  function highlightSvgFollowMeasureForNote(noteEl, barEl) {
    if (!noteEl) return false;
    const svg = noteEl.ownerSVGElement;
    if (!svg) return false;

    const b = barEl || findNearestBarElForNote(noteEl);
    if (!b) return false;

    const bandY = getRectAttr(b, "y");
    const bandH = getRectAttr(b, "height");
    if (bandY == null || bandH == null) return false;
    const bandTop = bandY;
    const bandBottom = bandY + bandH;

    const noteX = getRectAttr(noteEl, "x");
    const noteW = getRectAttr(noteEl, "width") || 0;
    if (noteX == null) return false;
    const noteCenterX = noteX + noteW * 0.5;

    const barsOnLine = getBarRectsInBand(bandTop, bandBottom, svg).map((rect) => ({
      el: rect.el,
      x: rect.x,
      xCenter: rect.w > 0 ? (rect.x + rect.w / 2) : rect.x,
      y: rect.y,
      h: rect.h,
    }));

    const notesOnLine = getNoteRectsInBand(bandTop, bandBottom, svg).map((rect) => ({
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
    }));

    let lineMinX = null;
    let lineMaxX = null;
    for (const n of notesOnLine) {
      const left = n.x;
      const right = n.x + n.w;
      lineMinX = (lineMinX == null) ? left : Math.min(lineMinX, left);
      lineMaxX = (lineMaxX == null) ? right : Math.max(lineMaxX, right);
    }

    let leftBarX = null;
    let rightBarX = null;
    for (const bar of barsOnLine) {
      const bx = Number.isFinite(bar.xCenter) ? bar.xCenter : bar.x;
      if (bx <= noteCenterX) {
        leftBarX = (leftBarX == null) ? bx : Math.max(leftBarX, bx);
      } else {
        rightBarX = (rightBarX == null) ? bx : Math.min(rightBarX, bx);
      }
    }

    const pad = 10;
    const fallbackLeft = lineMinX != null ? Math.max(0, lineMinX - pad) : Math.max(0, noteCenterX - 120);
    const fallbackRight = lineMaxX != null ? (lineMaxX + pad) : (noteCenterX + 120);
    const leftX = (leftBarX != null) ? leftBarX : fallbackLeft;
    const rightX = (rightBarX != null) ? rightBarX : fallbackRight;
    const width = Math.max(0, rightX - leftX);
    if (width < 4) return false;

    clearSvgFollowMeasureHighlight();
    const host = getOrCreateSvgOverlayHost(svg, b && b.parentNode);
    if (!host) return false;
    const rect = documentRef.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("class", "svg-follow-measure");
    rect.setAttribute("x", String(leftX));
    rect.setAttribute("y", String(bandTop));
    rect.setAttribute("width", String(width));
    rect.setAttribute("height", String(bandH));
    rect.setAttribute("pointer-events", "none");
    try { host.appendChild(rect); } catch {}
    lastSvgFollowMeasureEls = [rect];
    return true;
  }

  function highlightSvgFollowBarAtEditorOffset(editorOffset) {
    const out = getOutElement();
    if (!out || !getRenderPane()) return false;
    if (!Number.isFinite(editorOffset)) return false;
    const editorView = getEditorView();
    if (!editorView) return false;
    const editorText = editorView.state.doc.toString();
    const measure = findMeasureRangeAt(editorText, editorOffset);
    if (measure) {
      const start = mapEditorOffsetToRenderIdx(measure.start);
      const end = mapEditorOffsetToRenderIdx(measure.end);
      const hits = findBarElementsInRenderRange(start, end);
      if (hits.length) {
        clearSvgFollowBarHighlight();
        lastSvgFollowBarEls = hits;
        for (const el of lastSvgFollowBarEls) {
          try { el.classList.add("svg-follow-bar"); } catch {}
        }
        return hits[0] || false;
      }
    }
    clearSvgFollowBarHighlight();
    return false;
  }

  function setSvgPlayheadFromElements() {
    clearSvgPlayhead();
  }

  function pickClosestNoteElement(els) {
    const renderPane = getRenderPane();
    if (!renderPane || !els || !els.length) return null;
    const viewTop = renderPane.scrollTop;
    const viewCenter = viewTop + renderPane.clientHeight / 2;
    let best = null;
    let bestDist = Infinity;
    for (const el of els) {
      const rect = el.getBoundingClientRect();
      const containerRect = renderPane.getBoundingClientRect();
      const offsetTop = rect.top - containerRect.top + renderPane.scrollTop;
      const dist = Math.abs(offsetTop - viewCenter);
      if (dist < bestDist) {
        best = el;
        bestDist = dist;
      }
    }
    return best;
  }

  function invalidateNoteHighlightIndexCache() {
    noteHighlightIndexCache = null;
  }

  function clearNoteSelection() {
    const out = getOutElement();
    if (out) {
      for (const el of Array.from(out.querySelectorAll(".note-hl.note-select") || [])) {
        try { el.classList.remove("note-select"); } catch {}
      }
    }
    for (const el of lastNoteSelection) {
      try { el.classList.remove("note-select"); } catch {}
    }
    lastNoteSelection = [];
  }

  function clearCursorScoreHighlights() {
    pendingCursorNoteHighlightIdx = null;
    pendingCursorScoreRevealIdx = null;
    if (pendingCursorNoteHighlightRaf != null) {
      try { cancelAnimationFrameRef(pendingCursorNoteHighlightRaf); } catch {}
      pendingCursorNoteHighlightRaf = null;
    }
    if (pendingCursorScoreRevealRaf != null) {
      try { cancelAnimationFrameRef(pendingCursorScoreRevealRaf); } catch {}
      pendingCursorScoreRevealRaf = null;
    }
    clearNoteSelection();
    clearSvgFollowMeasureHighlight();
  }

  function extractRenderIdxFromElementClass(el) {
    if (el && typeof el.getAttribute === "function") {
      const raw = Number(el.getAttribute("data-start"));
      if (Number.isFinite(raw)) return raw;
    }
    if (!el || !el.classList) return null;
    for (const cls of Array.from(el.classList)) {
      const m = String(cls || "").match(/^_(\d+)_$/);
      if (m) return Number(m[1]);
    }
    return null;
  }

  function readHighlightRect(el) {
    const x = getRectAttr(el, "x");
    const y = getRectAttr(el, "y");
    const h = getRectAttr(el, "height");
    if (x == null || y == null || h == null) return null;
    const w = getRectAttr(el, "width");
    const start = Number(el.dataset && el.dataset.start);
    const stop = Number(el.dataset && el.dataset.end);
    return {
      el,
      svg: el.ownerSVGElement || null,
      x,
      y,
      w: w == null ? 0 : w,
      h,
      start: Number.isFinite(start) ? start : null,
      stop: Number.isFinite(stop) ? stop : start,
    };
  }

  // One geometry snapshot per render: the follow highlight used to re-read every
  // bar and note attribute on each playhead update (O(N) per update). The rects
  // are static for a given render, so they are read once and band-searched.
  function buildNoteHighlightIndexCache() {
    if (noteHighlightIndexCache) return noteHighlightIndexCache;
    const out = getOutElement();
    if (!out) return null;
    const map = new Map();
    const idxs = [];
    const noteRects = [];
    const els = out.querySelectorAll(".note-hl");
    for (const el of Array.from(els || [])) {
      const idx = extractRenderIdxFromElementClass(el);
      if (!Number.isFinite(idx)) continue;
      if (!map.has(idx)) {
        map.set(idx, []);
        idxs.push(idx);
      }
      map.get(idx).push(el);
      const rect = readHighlightRect(el);
      if (rect) noteRects.push(rect);
    }
    idxs.sort((a, b) => a - b);
    const barsInOrder = Array.from(out.querySelectorAll(".bar-hl"))
      .map(readHighlightRect)
      .filter(Boolean);
    const barsByY = barsInOrder.slice().sort((a, b) => a.y - b.y);
    const notesByY = noteRects.slice().sort((a, b) => a.y - b.y);
    const rangesUsable = barsInOrder.every((rect, index) => (
      Number.isFinite(rect.start)
      && Number.isFinite(rect.stop)
      && (index === 0
        || (rect.start >= barsInOrder[index - 1].start && rect.stop >= barsInOrder[index - 1].stop))
    ));
    noteHighlightIndexCache = {
      map,
      idxs,
      barsInOrder,
      barsByY,
      notesByY,
      barsOrdered: rangesUsable,
      barMaxH: barsByY.reduce((max, rect) => Math.max(max, rect.h), 0),
      noteMaxH: notesByY.reduce((max, rect) => Math.max(max, rect.h), 0),
    };
    return noteHighlightIndexCache;
  }

  // Elements overlapping [bandTop, bandBottom] have y in (bandTop - maxH, bandBottom),
  // so a binary search over the y-sorted list plus an exact overlap check is enough.
  function rectsInBand(list, maxHeight, bandTop, bandBottom, svg = null) {
    if (!Array.isArray(list) || !list.length) return [];
    const minY = bandTop - Math.max(0, maxHeight);
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].y <= minY) lo = mid + 1;
      else hi = mid;
    }
    const hits = [];
    for (let i = lo; i < list.length; i += 1) {
      const rect = list[i];
      if (rect.y >= bandBottom) break;
      if (rect.y + rect.h <= bandTop) continue;
      if (svg && rect.svg !== svg) continue;
      hits.push(rect);
    }
    return hits;
  }

  // Bars are painted in document order with monotonic [start, stop) ranges, so the
  // overlapping set is a contiguous slice (two binary searches). If a render does
  // not satisfy that assumption, fall back to the exact linear filter.
  function findBarElementsInRenderRange(renderStart, renderEnd) {
    const start = Number(renderStart);
    const end = Number(renderEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
    const cache = buildNoteHighlightIndexCache();
    if (!cache || !cache.barsInOrder.length) return [];
    const bars = cache.barsInOrder;
    if (!cache.barsOrdered) {
      return bars
        .filter((rect) => Number.isFinite(rect.start) && rect.start < end && rect.stop > start)
        .map((rect) => rect.el);
    }
    let lo = 0;
    let hi = bars.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].stop > start) hi = mid;
      else lo = mid + 1;
    }
    const first = lo;
    let hiEnd = bars.length;
    while (lo < hiEnd) {
      const mid = (lo + hiEnd) >> 1;
      if (bars[mid].start >= end) hiEnd = mid;
      else lo = mid + 1;
    }
    const hits = [];
    for (let i = first; i < lo; i += 1) hits.push(bars[i].el);
    return hits;
  }

  function getBarRectsInBand(bandTop, bandBottom, svg = null) {
    const cache = buildNoteHighlightIndexCache();
    return cache ? rectsInBand(cache.barsByY, cache.barMaxH, bandTop, bandBottom, svg) : [];
  }

  function getNoteRectsInBand(bandTop, bandBottom, svg = null) {
    const cache = buildNoteHighlightIndexCache();
    return cache ? rectsInBand(cache.notesByY, cache.noteMaxH, bandTop, bandBottom, svg) : [];
  }

  function queryNoteHighlightElementsByRenderIdx(renderIdx) {
    if (!Number.isFinite(renderIdx) || renderIdx < 0) return [];
    const cache = buildNoteHighlightIndexCache();
    if (!cache || !cache.map) return [];
    const hit = cache.map.get(renderIdx);
    return Array.isArray(hit) ? hit : [];
  }

  function findNearestNoteHighlightElements(renderIdx, maxDelta = 240) {
    const idx = Number(renderIdx);
    if (!Number.isFinite(idx)) return [];
    const cap = Math.max(0, Number(maxDelta) || 0);
    const cache = buildNoteHighlightIndexCache();
    if (!cache || !cache.map || !Array.isArray(cache.idxs) || !cache.idxs.length) return [];

    const exact = cache.map.get(idx);
    if (Array.isArray(exact) && exact.length) return exact;

    const list = cache.idxs;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] < idx) lo = mid + 1;
      else hi = mid;
    }
    const right = lo < list.length ? list[lo] : null;
    const left = lo > 0 ? list[lo - 1] : null;

    const rightDist = Number.isFinite(right) ? Math.abs(right - idx) : Infinity;
    const leftDist = Number.isFinite(left) ? Math.abs(idx - left) : Infinity;
    let winner = null;
    if (rightDist === leftDist) {
      winner = Number.isFinite(right) ? right : left;
    } else {
      winner = rightDist < leftDist ? right : left;
    }
    if (!Number.isFinite(winner)) return [];
    if (Math.abs(winner - idx) > cap) return [];
    const hit = cache.map.get(winner);
    return Array.isArray(hit) ? hit : [];
  }

  function findNoteHighlightElementsInRenderRange(renderStart, renderEnd) {
    const start = Number(renderStart);
    const end = Number(renderEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
    const cache = buildNoteHighlightIndexCache();
    if (!cache || !cache.map || !Array.isArray(cache.idxs)) return [];
    const matches = [];
    for (const idx of cache.idxs) {
      if (idx < start) continue;
      if (idx > end) break;
      const elements = cache.map.get(idx);
      if (Array.isArray(elements)) matches.push(...elements);
    }
    return matches;
  }

  function highlightRenderNoteAtIndex(renderIdx, { scrollToNote: scroll = scrollToNote } = {}) {
    const out = getOutElement();
    if (!out) return;
    clearNoteSelection();
    if (!Number.isFinite(renderIdx)) return;
    const els = out.querySelectorAll(".note-hl._" + renderIdx + "_");
    if (!els.length) return;
    lastNoteSelection = Array.from(els);
    for (const el of lastNoteSelection) {
      try { el.classList.add("note-select"); } catch {}
    }
    const chosen = pickClosestNoteElement(lastNoteSelection);
    if (chosen) scroll(chosen);
  }

  function highlightEditorNoteAtIndex(editorIdx, { scrollToNote: scroll = scrollToNote } = {}) {
    const renderIdx = Number.isFinite(editorIdx) ? mapEditorOffsetToRenderIdx(editorIdx) : editorIdx;
    highlightRenderNoteAtIndex(renderIdx, { scrollToNote: scroll });
  }

  function scheduleCursorNoteHighlight(editorIdx) {
    pendingCursorNoteHighlightIdx = editorIdx;
    if (pendingCursorNoteHighlightRaf != null) return;
    pendingCursorNoteHighlightRaf = requestAnimationFrameRef(() => {
      pendingCursorNoteHighlightRaf = null;
      const next = pendingCursorNoteHighlightIdx;
      pendingCursorNoteHighlightIdx = null;
      if (!getFollowEnabled() || isRawMode() || isPlaying()) return;
      const editorView = getEditorView();
      if (editorView && editorView.state.selection.main.empty === false) return;
      highlightEditorNoteAtIndex(next, { scrollToNote });
    });
  }

  function revealEditorCursorInScore(editorIdx) {
    if (isRawMode() || isPlaying() || !shouldRevealCursorInScore()) return false;
    const editorView = getEditorView();
    const editorText = editorView && editorView.state && editorView.state.doc
      ? editorView.state.doc.toString()
      : "";
    const measure = resolveEditorMeasureRangeForScore(editorText, editorIdx);
    const targetEditorIdx = measure && Number.isFinite(measure.from) ? measure.from : editorIdx;
    const renderIdx = Number.isFinite(targetEditorIdx)
      ? mapEditorOffsetToRenderIdx(targetEditorIdx)
      : targetEditorIdx;
    if (!Number.isFinite(renderIdx)) return false;
    const renderEnd = measure && Number.isFinite(measure.to)
      ? mapEditorOffsetToRenderIdx(measure.to)
      : renderIdx;
    const inMeasure = findNoteHighlightElementsInRenderRange(renderIdx, renderEnd);
    const exact = queryNoteHighlightElementsByRenderIdx(renderIdx);
    const candidates = inMeasure.length
      ? inMeasure
      : exact.length ? exact : findNearestNoteHighlightElements(renderIdx);
    const chosen = candidates.length ? pickClosestNoteElement(candidates) : null;
    if (!chosen) {
      clearSvgFollowMeasureHighlight();
      return false;
    }
    highlightSvgFollowMeasureForNote(chosen, findNearestBarElForNote(chosen));
    const scrollTarget = lastSvgFollowMeasureEls[0] || chosen;
    scrollToNote(scrollTarget, { placement: "comfortable-center" });
    return true;
  }

  function scheduleCursorScoreReveal(editorIdx) {
    pendingCursorScoreRevealIdx = editorIdx;
    if (pendingCursorScoreRevealRaf != null) return;
    pendingCursorScoreRevealRaf = requestAnimationFrameRef(() => {
      pendingCursorScoreRevealRaf = null;
      const next = pendingCursorScoreRevealIdx;
      pendingCursorScoreRevealIdx = null;
      const editorView = getEditorView();
      if (editorView && editorView.state.selection.main.empty === false) return;
      revealEditorCursorInScore(next);
    });
  }

  return {
    clearNoteSelection,
    clearCursorScoreHighlights,
    clearSvgFollowBarHighlight,
    clearSvgFollowMeasureHighlight,
    clearSvgPlayhead,
    extractRenderIdxFromElementClass,
    findNoteHighlightElementsInRenderRange,
    findNearestBarElForNote,
    findNearestNoteHighlightElements,
    getSvgPlayheadElement,
    highlightSvgFollowBarAtEditorOffset,
    highlightSvgFollowMeasureForNote,
    highlightEditorNoteAtIndex,
    highlightRenderNoteAtIndex,
    invalidateNoteHighlightIndexCache,
    pickClosestNoteElement,
    queryNoteHighlightElementsByRenderIdx,
    revealEditorCursorInScore,
    scheduleCursorNoteHighlight,
    scheduleCursorScoreReveal,
    setSvgPlayheadFromElements,
  };
}

export { createScoreHighlightController };
