## Settings structure

### Goals

- Keep settings intuitive for users and maintainable for developers.
- Preserve tolerant-read / strict-write: unknown keys must be tolerated; writes must be validated and normalized.

### Source of truth

The settings schema is defined once, in `src/shared/settings/schema.mjs`:

- `SETTINGS_PANELS` — the ordered Settings tabs (`key`, `label`, `hint`).
- `getSettingsSchema({ platform })` — the entries with their defaults.
- `getDefaultSettings()` — defaults reduced from the same entries.

Each entry defines:
- key
- type
- default
- section / group / groupOrder (grouping inside a panel)
- `panel` — which Settings tab renders the entry (required for every entry with `ui`)
- (optional) `order` — explicit position inside its group
- (optional) `hidden` — persist the key but never render it
- (optional) label/help
- (optional) UI rendering hints (`ui`)
- (optional) `advanced` / `legacy` flags

`src/main/settings_schema.js` is a thin CommonJS facade over that module; the
main process persists and normalizes settings in `src/main/index.js`
(`updateSettings()`) and sends the platform-resolved schema to the renderer, so
platform-specific defaults are decided in one place.

The renderer Settings modal (`src/renderer/settings.js`) is generated from that
data alone: tabs come from `SETTINGS_PANELS`, and each panel collects the entries
whose `panel` matches. There is no per-key allowlist and no fallback copy of the
schema.

### Adding a new setting

1. Add an entry to `src/shared/settings/schema.mjs`.
2. If the setting needs validation/normalization, update `updateSettings()` in `src/main/index.js`.
3. If the setting should appear in the Settings modal:
   - add `label` (and optional `help`)
   - add `ui` with an `input` type (`checkbox`, `text`, `number`, `percent`, `code`, `drumVelocityMap`)
   - add `panel` with one of `SETTINGS_PANEL_KEYS` and a `section` (used as the group title fallback)
   - decide whether it is `advanced`
   - use `order` only to pin a position inside its group; otherwise entries sort by label
   - use `hidden: true` to keep a persisted key out of the modal
4. If the setting is controlled outside the modal (e.g. toolbar), omit `ui`.
5. Run `npm run -s test:settings` — it fails if a UI entry has no valid panel, if a panel would render empty, or if the schema is duplicated anywhere.

### Backward compatibility rules

- Do not rename keys. If you must, implement a migration that reads old keys and writes the new one while preserving behavior.
- Unknown keys in persisted settings must not be deleted automatically.
- Prefer conservative behavior: refuse risky transforms rather than silently corrupting user data.

