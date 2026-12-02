// CommonJS facade over the single settings schema definition.
//
// The schema itself lives in `src/shared/settings/schema.mjs` so the main
// process, the renderer, and the test harnesses read one source of truth.
// Keep this facade thin: it only resolves the platform defaults (main knows the
// real `process.platform`) and preserves the historical require() path.
const shared = require("../shared/settings/schema.mjs");

function getSettingsSchema() {
  return shared.getSettingsSchema();
}

function getDefaultSettings() {
  return shared.getDefaultSettings();
}

module.exports = {
  getSettingsSchema,
  getDefaultSettings,
};
