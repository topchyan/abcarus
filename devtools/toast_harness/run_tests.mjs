#!/usr/bin/env node
// Toast levels harness: toasts must be visible by default (the old prefix
// allowlist silently dropped most messages), while explicit "debug" toasts stay
// behind the debug-messages setting.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const source = await readFile(resolve("src/renderer/app/ui/toast_hover_controller.js"), "utf8");
const encoded = Buffer.from(source, "utf8").toString("base64");
const { createToastHoverController, normalizeToastLevel, TOAST_LEVELS } = await import(
  `data:text/javascript;base64,${encoded}`
);

const timerDelays = [];
let timerSeq = 0;
globalThis.setTimeout = (fn, delay) => {
  timerDelays.push(delay);
  timerSeq += 1;
  // Do not fire: tests only inspect scheduling.
  return { id: timerSeq, fn };
};
globalThis.clearTimeout = () => {};

function createElementStub() {
  const classes = new Set();
  const children = [];
  return {
    dataset: {},
    textContent: "",
    title: "",
    className: "",
    type: "",
    classes,
    children,
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
    appendChild(child) {
      children.push(child);
    },
    addEventListener(type, handler) {
      this.listeners = this.listeners || {};
      this.listeners[type] = handler;
    },
  };
}

function createDocumentStub() {
  return { createElement: () => createElementStub() };
}

function makeController({ debugMessages = false } = {}) {
  const toastElement = createElementStub();
  const controller = createToastHoverController({
    documentRef: createDocumentStub(),
    toastElement,
    hoverElement: createElementStub(),
    isDebugMessagesEnabled: () => debugMessages,
  });
  return { controller, toastElement };
}

const isShown = (toastElement) => toastElement.classes.has("show");

// --- level vocabulary -------------------------------------------------------
assert.deepEqual(TOAST_LEVELS, ["debug", "info", "warn", "error"]);
assert.equal(normalizeToastLevel("warn"), "warn");
assert.equal(normalizeToastLevel("WARN"), "warn");
assert.equal(normalizeToastLevel(""), "info");
assert.equal(normalizeToastLevel(undefined), "info");
assert.equal(normalizeToastLevel("nonsense"), "info");

// --- the regression: unprefixed messages are visible ------------------------
{
  const { controller, toastElement } = makeController();
  const message = "Exported PDF: /home/user/tune.pdf";
  controller.showToast(message);
  assert.ok(isShown(toastElement), "unprefixed informational toast must be visible");
  assert.equal(toastElement.textContent, message);
  assert.equal(toastElement.dataset.level, "info");
}

{
  const { controller, toastElement } = makeController();
  controller.showToast("Rendered in 240 ms");
  assert.ok(isShown(toastElement), "the prefix allowlist must be gone");
}

// --- numeric second argument keeps working as a duration --------------------
{
  timerDelays.length = 0;
  const { controller, toastElement } = makeController();
  controller.showToast("Saved.", 1234);
  assert.ok(isShown(toastElement));
  assert.deepEqual(timerDelays, [1234], "numeric duration must be preserved");
}

// --- explicit levels are always visible and get sane defaults ---------------
for (const [level, expectedDelay] of [["warn", 5200], ["error", 8000]]) {
  timerDelays.length = 0;
  const { controller, toastElement } = makeController();
  controller.showToast("Something needs attention.", { level });
  assert.ok(isShown(toastElement), `${level} toast must be visible without debug mode`);
  assert.equal(toastElement.dataset.level, level);
  assert.deepEqual(timerDelays, [expectedDelay], `${level} toast default duration`);
}

{
  timerDelays.length = 0;
  const { controller, toastElement } = makeController();
  controller.showToast("Custom.", { level: "error", durationMs: 1000 });
  assert.deepEqual(timerDelays, [1000], "explicit durationMs must win");
}

// --- debug level is gated by the debug-messages setting ---------------------
{
  const { controller, toastElement } = makeController({ debugMessages: false });
  controller.showToast("Rendered in 240 ms", { level: "debug" });
  assert.equal(isShown(toastElement), false, "debug toast must stay hidden by default");
  assert.equal(toastElement.textContent, "");
  assert.equal(toastElement.dataset.level, undefined);
}

{
  const { controller, toastElement } = makeController({ debugMessages: true });
  controller.showToast("Rendered in 240 ms", { level: "debug" });
  assert.ok(isShown(toastElement), "debug toast must appear when debug messages are enabled");
  assert.equal(toastElement.dataset.level, "debug");
}

// --- unknown levels fall back to info (visible) -----------------------------
{
  const { controller, toastElement } = makeController();
  controller.showToast("Unknown level.", { level: "warning" });
  assert.ok(isShown(toastElement));
  assert.equal(toastElement.dataset.level, "info");
}

// --- empty messages are ignored -------------------------------------------
{
  const { controller, toastElement } = makeController();
  controller.showToast("   ");
  assert.equal(isShown(toastElement), false);
  assert.equal(toastElement.textContent, "");
}

// --- action toasts follow the same visibility rules ------------------------
{
  const { controller, toastElement } = makeController();
  let clicked = 0;
  controller.showToastWithAction("Save/Discard?", "Discard", () => { clicked += 1; });
  assert.ok(isShown(toastElement));
  assert.equal(toastElement.children.length, 2, "action toast renders text + button");
  const [text, button] = toastElement.children;
  assert.equal(text.textContent, "Save/Discard?");
  assert.equal(button.textContent, "Discard");
  assert.equal(button.className, "toast-action");
  button.listeners.click({ preventDefault() {}, stopPropagation() {} });
  assert.equal(clicked, 1);
  assert.equal(isShown(toastElement), false, "clicking the action hides the toast");
}

{
  const { controller, toastElement } = makeController();
  controller.showToastWithAction("Debug only.", "Undo", () => {}, { level: "debug" });
  assert.equal(isShown(toastElement), false, "debug action toast must stay hidden by default");
  assert.equal(toastElement.children.length, 0);
}

// --- the allowlist implementation is gone ---------------------------------
assert.equal(
  /criticalPrefixes|isCriticalToast/.test(source),
  false,
  "toast_hover_controller.js must not keep the message-prefix allowlist"
);

// eslint-disable-next-line no-console
console.log("toast harness: all tests passed");
