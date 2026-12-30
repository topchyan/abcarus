import { createRenderPayloadController } from "./render_payload_controller.js";
import {
  getRenderCompatMapFromPayload,
  mapEditorOffsetToRenderIdx as mapEditorOffsetToRenderIdxCore,
  mapRenderIdxToEditorOffset as mapRenderIdxToEditorOffsetCore,
  mapRenderOffsetToSourceOffset as mapRenderOffsetToSourceOffsetCore,
  mapSourceOffsetToRenderOffset as mapSourceOffsetToRenderOffsetCore,
  normalizeHeaderNoneSpacing,
  stripSepForRender,
} from "./render_payload_model.js";
import { createRenderPipelineController } from "./render_pipeline_controller.js";

function findAbcCommentStart(line) {
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\") {
      escaped = !escaped;
      continue;
    }
    if (ch === "%" && !escaped) return i;
    escaped = false;
  }
  return -1;
}

function normalizeAbcLineAccidentals(line) {
  const commentAt = findAbcCommentStart(line);
  if (commentAt < 0) return line.replace(/([_^])3\/4/g, "$13/2");
  const code = line.slice(0, commentAt);
  const comment = line.slice(commentAt);
  return code.replace(/([_^])3\/4/g, "$13/2") + comment;
}

export function normalizeAccThreeQuarterToneForAbc2svg(text) {
  // abc2svg renders the equivalent three-quarter-tone accidental as 3/2 semitones.
  // Comments and %%-directives are not music: leave them untouched so a stale
  // commented-out microtonal header cannot trigger compatibility rewrites.
  return String(text || "")
    .split(/(\r\n|\n|\r)/)
    .map((part, index) => (index % 2 === 1 ? part : normalizeAbcLineAccidentals(part)))
    .join("");
}

export function createRenderRuntime({
  consoleRef = typeof console !== "undefined" ? console : null,
} = {}) {
  let payloadController = null;
  let pipelineController = null;

  function assertCleanAbcText(text, originLabel) {
    const source = String(text || "");
    if (!source.includes("[object Object]")) return true;
    if (consoleRef && typeof consoleRef.error === "function") {
      consoleRef.error(
        `[abcarus] ABC text corruption detected (${originLabel || "unknown"}): contains "[object Object]"`,
      );
    }
    return false;
  }

  function initializePayload(options = {}) {
    payloadController = createRenderPayloadController({
      ...options,
      assertCleanAbcText,
    });
    return payloadController;
  }

  function initializePipeline(options = {}) {
    pipelineController = createRenderPipelineController({
      ...options,
      normalizeHeaderText: normalizeHeaderNoneSpacing,
      stripSepForRender,
      assertCleanAbcText,
    });
    return pipelineController;
  }

  function getRenderPayload() {
    return payloadController
      ? payloadController.getRenderPayload()
      : { text: "", offset: 0, empty: true };
  }

  function getLastRenderPayload() {
    return pipelineController ? pipelineController.getLastPayload() : null;
  }

  function getRenderCompatMap() {
    return getRenderCompatMapFromPayload(getLastRenderPayload());
  }

  function mapSourceOffsetToRenderOffset(offset, compatMap = getRenderCompatMap()) {
    return mapSourceOffsetToRenderOffsetCore(offset, compatMap);
  }

  function mapRenderOffsetToSourceOffset(offset, compatMap = getRenderCompatMap()) {
    return mapRenderOffsetToSourceOffsetCore(offset, compatMap);
  }

  function mapEditorOffsetToRenderIdx(editorOffset, payload = getLastRenderPayload()) {
    return mapEditorOffsetToRenderIdxCore(editorOffset, payload);
  }

  function mapRenderIdxToEditorOffset(renderIdx, payload = getLastRenderPayload()) {
    return mapRenderIdxToEditorOffsetCore(renderIdx, payload);
  }

  function clearOutput(statusText = "Ready") {
    if (pipelineController) pipelineController.clearOutput(statusText);
  }

  function scheduleRender(options = {}) {
    if (pipelineController) pipelineController.scheduleRenderNow(options);
  }

  function renderNow() {
    if (pipelineController) pipelineController.renderNow();
  }

  return {
    assertCleanAbcText,
    clearOutput,
    getLastRenderPayload,
    getRenderCompatMap,
    getRenderPayload,
    initializePayload,
    initializePipeline,
    mapEditorOffsetToRenderIdx,
    mapRenderIdxToEditorOffset,
    mapRenderOffsetToSourceOffset,
    mapSourceOffsetToRenderOffset,
    normalizeAccThreeQuarterToneForAbc2svg,
    normalizeHeaderNoneSpacing,
    renderNow,
    scheduleRender,
    stripSepForRender,
  };
}
