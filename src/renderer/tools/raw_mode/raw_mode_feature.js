function buildRawFileText({ headerText, bodyText }) {
  let header = String(headerText || "");
  const body = String(bodyText || "");
  if (header && !/[\r\n]$/.test(header) && /^\s*X:/.test(body)) {
    header += "\n";
  }
  return header ? header + body : body;
}

function createRawModeFeature({
  documentRef = typeof document !== "undefined" ? document : null,
  elements = {},
  getCurrentDoc = () => null,
  patchCurrentDoc = () => {},
  getActiveFilePath = () => "",
  beginRawFullFileContext = () => {},
  getActiveTuneId = () => "",
  getActiveTuneMeta = () => null,
  setRawActiveTuneContext = () => {},
  clearUnsavedDiscardState = () => {},
  getHeaderDirty = () => false,
  setHeaderClean = () => {},
  getHeaderText = () => "",
  getEditorText = () => "",
  getEditorView = () => null,
  scrollEditor = () => {},
  setEditorText = () => {},
  setSuppressDirty = () => {},
  setFocusModeEnabled = () => {},
  setBarMismatchMarkers = () => {},
  applyRightSplitSizesFromRatio = () => {},
  updateSourceLinkPanel = () => {},
  showToast = () => {},
  showOpenError = async () => {},
  showSaveError = async () => {},
  setStatus = () => {},
  withFileLock = async (_filePath, operation) => operation(),
  pathsEqual = (a, b) => String(a || "") === String(b || ""),
  readFile = async () => ({ ok: false, error: "Unable to read file." }),
  writeFile = async () => ({ ok: false, error: "Unable to write file." }),
  refreshLibraryFile = async () => null,
  getActiveFileEntry = () => null,
  findHeaderEndOffset = () => 0,
  findTuneById = () => null,
  safeFirstTuneId = () => "",
  selectTune = async () => ({ ok: false }),
  stopPlaybackTransport = () => {},
  updateHeaderStateUI = () => {},
  updateFileHeaderPanel = () => {},
  updateFileContext = () => {},
  setDirtyIndicator = () => {},
  ensureSafeToAbandonCurrentDoc = async () => true,
  ensureSafeToEnterRaw = null,
  normalizeCleanStateBeforeRaw = null,
  confirmUnsavedChanges = async () => "cancel",
  setTuneMetaText = () => {},
  buildTuneMetaLabel = () => "",
  markActiveTuneButton = () => {},
} = {}) {
  const state = {
    rawMode: false,
    rawModeFilePath: null,
    rawModeHeaderEndOffset: 0,
    rawModeOriginalTuneId: null,
    transitionInProgress: false,
  };

  function patchState(patch = {}) {
    if (Object.prototype.hasOwnProperty.call(patch, "rawMode")) state.rawMode = Boolean(patch.rawMode);
    if (Object.prototype.hasOwnProperty.call(patch, "rawModeFilePath")) state.rawModeFilePath = patch.rawModeFilePath || null;
    if (Object.prototype.hasOwnProperty.call(patch, "rawModeHeaderEndOffset")) state.rawModeHeaderEndOffset = Number(patch.rawModeHeaderEndOffset) || 0;
    if (Object.prototype.hasOwnProperty.call(patch, "rawModeOriginalTuneId")) state.rawModeOriginalTuneId = patch.rawModeOriginalTuneId || null;
  }

  function isEnabled() {
    return Boolean(state.rawMode);
  }

  function getFilePath() {
    return state.rawModeFilePath || null;
  }

  function setFilePath(filePath) {
    state.rawModeFilePath = filePath || null;
  }

  function getHeaderEndOffset() {
    return Number(state.rawModeHeaderEndOffset) || 0;
  }

  function setHeaderEndOffset(value) {
    state.rawModeHeaderEndOffset = Number(value) || 0;
  }

  function resetState() {
    state.rawModeFilePath = null;
    state.rawModeHeaderEndOffset = 0;
    state.rawModeOriginalTuneId = null;
  }

  function setUi(enabled) {
    const next = Boolean(enabled);
    patchState({ rawMode: next });
    if (next) setFocusModeEnabled(false);
    if (next) setBarMismatchMarkers([]);
    if (documentRef && documentRef.body) documentRef.body.classList.toggle("raw-mode", next);
    if (elements.rawButton) {
      elements.rawButton.classList.toggle("toggle-active", next);
      elements.rawButton.setAttribute("aria-pressed", next ? "true" : "false");
    }
    applyRightSplitSizesFromRatio();
    if (elements.playPauseButton) elements.playPauseButton.disabled = next;
    if (elements.stopButton) elements.stopButton.disabled = next;
    if (elements.followButton) elements.followButton.disabled = next;
    if (elements.errorsButton) elements.errorsButton.disabled = next;
    if (elements.scanErrorsButton) elements.scanErrorsButton.disabled = next;
    if (elements.errorsIndicator) elements.errorsIndicator.disabled = next;
    updateSourceLinkPanel();
    updateFileContext();
  }

  async function save() {
    const currentDoc = getCurrentDoc();
    const activeFilePath = getActiveFilePath();
    const filePath = state.rawModeFilePath || (currentDoc && currentDoc.path) || activeFilePath;
    if (!filePath) {
      await showSaveError("No file path available for raw save.");
      return false;
    }
    const activeTuneMeta = getActiveTuneMeta();
    const preferred = (activeTuneMeta && pathsEqual(activeTuneMeta.path, filePath))
      ? { xNumber: activeTuneMeta.xNumber || "", indexInFile: activeTuneMeta.indexInFile || 0 }
      : { xNumber: "", indexInFile: 0 };
    const headerText = getHeaderText();
    const bodyText = getEditorText();
    const fullText = buildRawFileText({ headerText, bodyText });

    return withFileLock(filePath, async () => {
      // Raw mode owns the complete editable buffer. A save writes that buffer;
      // structural Library operations are the only writes that need a baseline guard.
      const saveRes = await writeFile(filePath, fullText, {});
      if (!saveRes || !saveRes.ok) {
        await showSaveError((saveRes && saveRes.error) ? saveRes.error : "Unable to save file.");
        return false;
      }

      setHeaderClean();
      updateHeaderStateUI();
      patchCurrentDoc({ path: filePath, content: bodyText, dirty: false });
      setDirtyIndicator(false);

      const updatedFile = await refreshLibraryFile(filePath, { force: true });
      updateFileContext();
      if (updatedFile && Number.isFinite(updatedFile.headerEndOffset)) {
        patchState({ rawModeHeaderEndOffset: Number(updatedFile.headerEndOffset) || 0 });
      }
      if (isEnabled()) {
        const entry = updatedFile || getActiveFileEntry();
        const tunes = entry && entry.tunes ? entry.tunes : [];
        if (tunes.length) {
          let nextTune = null;
          if (!nextTune && Number.isFinite(Number(preferred.indexInFile)) && Number(preferred.indexInFile) > 0) {
            nextTune = tunes[Math.min(tunes.length - 1, Math.max(0, Number(preferred.indexInFile) - 1))];
          }
          if (!nextTune && preferred.xNumber) {
            nextTune = tunes.find((t) => String(t.xNumber || "") === String(preferred.xNumber));
          }
          if (!nextTune) nextTune = tunes[0];
          if (nextTune && nextTune.id) {
            if (elements.tuneSelect) elements.tuneSelect.value = nextTune.id;
            setActiveTune(nextTune.id);
          }
        }
      }
      setStatus("File saved.");
      return true;
    });
  }

  function setActiveTune(tuneId) {
    if (!tuneId) return;
    const res = findTuneById(tuneId);
    if (!res) return;
    const meta = {
      id: res.tune.id,
      path: res.file.path,
      basename: res.file.basename,
      indexInFile: res.tune.indexInFile,
      xNumber: res.tune.xNumber,
      title: res.tune.title || "",
      composer: res.tune.composer || "",
      key: res.tune.key || "",
      startLine: res.tune.startLine,
      endLine: res.tune.endLine,
      startOffset: res.tune.startOffset,
      endOffset: res.tune.endOffset,
    };
    setRawActiveTuneContext(tuneId, meta);
    markActiveTuneButton(tuneId);
    setTuneMetaText(buildTuneMetaLabel(meta));
  }

  function scrollToTune(tuneId) {
    const res = findTuneById(tuneId);
    if (!res) return;
    const bodyStart = getHeaderEndOffset();
    const pos = Math.max(0, Number(res.tune.startOffset) - bodyStart);
    scrollToPosInEditor(pos, { y: "start" });
    const win = documentRef && documentRef.defaultView;
    if (win && typeof win.requestAnimationFrame === "function") {
      win.requestAnimationFrame(() => scrollToPosInEditor(pos, { y: "start" }));
    }
  }

  function scrollToPosInEditor(pos, { y = "start" } = {}) {
    scrollEditor(getEditorView(), pos, { y });
  }

  async function confirmLeave(contextLabel, { save: saveAction } = {}) {
    const currentDoc = getCurrentDoc();
    const fileDirty = Boolean(currentDoc && currentDoc.dirty);
    const headerDirty = Boolean(getHeaderDirty());
    if (!fileDirty && !headerDirty) return true;
    const choice = await confirmUnsavedChanges(contextLabel || "continuing");
    if (choice === "cancel") return false;
    if (choice === "save") {
      const saved = typeof saveAction === "function" ? await saveAction() : await save();
      return Boolean(saved);
    }
    if (choice === "dont_save") {
      return discardUnsavedRawState();
    }
    return false;
  }

  async function enter() {
    if (state.transitionInProgress || isEnabled()) return;
    state.transitionInProgress = true;
    try {
      const activeTuneMeta = getActiveTuneMeta();
      const currentDoc = getCurrentDoc();
      const filePath = (activeTuneMeta && activeTuneMeta.path)
        ? activeTuneMeta.path
        : (getActiveFilePath() || (currentDoc && currentDoc.path) || null);
      if (!filePath) {
        showToast("No active file to open in raw mode.", 2200);
        return;
      }

      const readRes = await readFile(filePath);
      if (!readRes || !readRes.ok) {
        await showOpenError((readRes && readRes.error) ? readRes.error : "Unable to read file.");
        return;
      }
      const fullText = String(readRes.data || "");

      if (typeof normalizeCleanStateBeforeRaw === "function") {
        try { await normalizeCleanStateBeforeRaw(filePath, fullText); } catch {}
      }
      const ok = typeof ensureSafeToEnterRaw === "function"
        ? await ensureSafeToEnterRaw(filePath, "switching to raw mode")
        : await ensureSafeToAbandonCurrentDoc("switching to raw mode");
      if (!ok) return;

      try { stopPlaybackTransport(); } catch {}

      beginRawFullFileContext(filePath, "raw_mode");
      const updatedFile = await refreshLibraryFile(filePath, { force: true });
      const entry = updatedFile || getActiveFileEntry();
      const headerEndOffset = entry && Number.isFinite(entry.headerEndOffset)
        ? Number(entry.headerEndOffset)
        : findHeaderEndOffset(fullText);
      const bodyText = String(fullText || "").slice(headerEndOffset);

      patchState({
        rawModeFilePath: filePath,
        rawModeHeaderEndOffset: headerEndOffset,
        rawModeOriginalTuneId: getActiveTuneId(),
      });

      setSuppressDirty(true);
      try {
        setEditorText(bodyText);
      } finally {
        setSuppressDirty(false);
      }
      patchCurrentDoc({ path: filePath, content: bodyText, dirty: false });
      setUi(true);
      updateFileHeaderPanel();
      setDirtyIndicator(false);
      const restore = state.rawModeOriginalTuneId;
      if (restore) {
        setActiveTune(restore);
        scrollToTune(restore);
      }
      setStatus("Raw mode.");
    } finally {
      state.transitionInProgress = false;
    }
  }

  async function exit() {
    if (state.transitionInProgress) return;
    if (!isEnabled()) return;
    state.transitionInProgress = true;
    try {
      const currentDoc = getCurrentDoc();
      const fileDirty = Boolean(currentDoc && currentDoc.dirty);
      const hdrDirty = Boolean(getHeaderDirty());
      if (fileDirty || hdrDirty) {
        const ok = await confirmLeave("leaving raw mode", { save });
        if (!ok) return;
      }
      setUi(false);
      const tuneToRestore = getActiveTuneId() || state.rawModeOriginalTuneId;
      patchState({ rawModeFilePath: null, rawModeHeaderEndOffset: 0, rawModeOriginalTuneId: null });
      const selected = await restoreTuneOrFirst(tuneToRestore);
      if (!selected) await restoreTuneOrFirst("");
      setStatus("Ready");
    } finally {
      state.transitionInProgress = false;
    }
  }

  async function restoreTuneOrFirst(tuneId) {
    if (tuneId) {
      const res = await selectTune(tuneId, { skipConfirm: true });
      if (res && res.ok) return true;
    }
    const firstId = safeFirstTuneId();
    if (firstId) {
      const res = await selectTune(firstId, { skipConfirm: true });
      return Boolean(res && res.ok);
    }
    return false;
  }

  async function leaveForAction(contextLabel) {
    if (state.transitionInProgress) return false;
    if (!isEnabled()) return true;
    state.transitionInProgress = true;
    try {
      const currentDoc = getCurrentDoc();
      const fileDirty = Boolean(currentDoc && currentDoc.dirty);
      const hdrDirty = Boolean(getHeaderDirty());
      if (fileDirty || hdrDirty) {
        const ok = await confirmLeave(contextLabel || "continuing", { save });
        if (!ok) return false;
      }
      setUi(false);
      patchState({ rawModeFilePath: null, rawModeHeaderEndOffset: 0, rawModeOriginalTuneId: null });
      return true;
    } finally {
      state.transitionInProgress = false;
    }
  }

  async function discardUnsavedRawState() {
    const currentDoc = getCurrentDoc();
    const filePath = state.rawModeFilePath || (currentDoc && currentDoc.path) || getActiveFilePath();
    if (filePath) {
      const readRes = await readFile(filePath);
      if (!readRes || !readRes.ok) {
        await showSaveError((readRes && readRes.error) ? readRes.error : "Unable to reload file.");
        return false;
      }
      const fullText = String(readRes.data || "");
      const updatedFile = await refreshLibraryFile(filePath, { force: true });
      const headerEndOffset = updatedFile && Number.isFinite(updatedFile.headerEndOffset)
        ? Number(updatedFile.headerEndOffset)
        : findHeaderEndOffset(fullText);
      const bodyText = fullText.slice(Math.max(0, headerEndOffset));
      const restoreTuneId = getActiveTuneId();
      patchState({ rawModeFilePath: filePath, rawModeHeaderEndOffset: headerEndOffset });
      setSuppressDirty(true);
      try {
        setEditorText(bodyText);
      } finally {
        setSuppressDirty(false);
      }
      patchCurrentDoc({ path: filePath, content: bodyText, dirty: false });
      updateFileContext();
      updateFileHeaderPanel();
      if (restoreTuneId) setActiveTune(restoreTuneId);
    }
    clearUnsavedDiscardState();
    setHeaderClean();
    updateHeaderStateUI();
    updateFileHeaderPanel();
    setDirtyIndicator(false);
    return true;
  }

  return {
    buildRawFileText,
    confirmLeave,
    discardUnsavedRawState,
    enter,
    exit,
    getFilePath,
    getHeaderEndOffset,
    isEnabled,
    leaveForAction,
    resetState,
    save,
    scrollToTune,
    setActiveTune,
    setFilePath,
    setHeaderEndOffset,
    setUi,
  };
}

export {
  buildRawFileText,
  createRawModeFeature,
};
