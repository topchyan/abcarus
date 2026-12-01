const TOAST_LEVELS = ["debug", "info", "warn", "error"];

const TOAST_DEFAULT_DURATION_MS = {
  debug: 4000,
  info: 4000,
  warn: 5200,
  error: 8000,
};

function normalizeToastLevel(level) {
  const value = String(level == null ? "" : level).trim().toLowerCase();
  return TOAST_LEVELS.includes(value) ? value : "info";
}

function normalizeToastOptions(durationMsOrOptions) {
  if (durationMsOrOptions && typeof durationMsOrOptions === "object") {
    const level = normalizeToastLevel(durationMsOrOptions.level);
    const requested = Number(durationMsOrOptions.durationMs);
    return {
      level,
      durationMs: Number.isFinite(requested) && requested > 0 ? requested : TOAST_DEFAULT_DURATION_MS[level],
    };
  }
  const requested = Number(durationMsOrOptions);
  return {
    level: "info",
    durationMs: Number.isFinite(requested) && requested > 0 ? requested : TOAST_DEFAULT_DURATION_MS.info,
  };
}

function createToastHoverController({
  documentRef = typeof document !== "undefined" ? document : null,
  toastElement = null,
  hoverElement = null,
  isDebugMessagesEnabled = () => false,
} = {}) {
  let toastTimer = null;
  let pinnedHoverStatusText = "";

  function clearToastTimer() {
    if (!toastTimer) return;
    clearTimeout(toastTimer);
    toastTimer = null;
  }

  // Levels replace the former prefix allowlist: everything except explicit
  // "debug" messages is always visible, so user-facing errors cannot be lost
  // because of a wording change.
  function canShowToast(level) {
    return normalizeToastLevel(level) !== "debug" || Boolean(isDebugMessagesEnabled());
  }

  function applyToastLevel(level) {
    if (!toastElement) return;
    try {
      toastElement.dataset.level = level;
    } catch {}
  }

  function showToast(message, durationMsOrOptions) {
    if (!toastElement) return;
    const text = String(message == null ? "" : message);
    if (!text.trim()) return;
    const { level, durationMs } = normalizeToastOptions(durationMsOrOptions);
    if (!canShowToast(level)) return;
    applyToastLevel(level);
    toastElement.textContent = text;
    toastElement.classList.add("show");
    clearToastTimer();
    toastTimer = setTimeout(() => {
      toastElement.classList.remove("show");
      toastTimer = null;
    }, durationMs);
  }

  function showToastWithAction(message, actionLabel, actionFn, durationMsOrOptions = 6000) {
    if (!toastElement) return;
    const messageText = String(message == null ? "" : message);
    if (!messageText.trim()) return;
    const { level, durationMs } = normalizeToastOptions(durationMsOrOptions);
    if (!canShowToast(level)) return;
    applyToastLevel(level);
    const label = String(actionLabel || "").trim();
    if (!label || typeof actionFn !== "function") {
      showToast(message, durationMsOrOptions);
      return;
    }

    toastElement.textContent = "";
    const text = documentRef ? documentRef.createElement("span") : null;
    const btn = documentRef ? documentRef.createElement("button") : null;
    if (!text || !btn) {
      showToast(message, durationMsOrOptions);
      return;
    }
    text.textContent = messageText;
    btn.type = "button";
    btn.className = "toast-action";
    btn.textContent = label;
    btn.addEventListener("click", (e) => {
      try { e.preventDefault(); e.stopPropagation(); } catch {}
      try { actionFn(); } catch {}
      try { toastElement.classList.remove("show"); } catch {}
      clearToastTimer();
    });
    toastElement.appendChild(text);
    toastElement.appendChild(btn);
    toastElement.classList.add("show");
    clearToastTimer();
    toastTimer = setTimeout(() => {
      toastElement.classList.remove("show");
      toastTimer = null;
    }, durationMs);
  }

  function setHoverStatus(text) {
    if (!hoverElement) return;
    const next = String(text || "");
    hoverElement.textContent = next;
    hoverElement.title = next;
  }

  function pinHoverStatus(_text) {
    pinnedHoverStatusText = "";
    setHoverStatus("");
  }

  function showHoverStatus(text) {
    const next = String(text || "");
    if (next) setHoverStatus(next);
    else setHoverStatus(pinnedHoverStatusText);
  }

  function restoreHoverStatus() {
    setHoverStatus(pinnedHoverStatusText);
  }

  return {
    canShowToast,
    pinHoverStatus,
    restoreHoverStatus,
    setHoverStatus,
    showHoverStatus,
    showToast,
    showToastWithAction,
  };
}

export {
  TOAST_LEVELS,
  createToastHoverController,
  normalizeToastLevel,
};
