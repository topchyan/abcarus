# Agent Notes for ABCarus

This repo is a small Electron app for working with ABC notation.

## Orientation (read first in new chats)
- [ORIENTATION.md](ORIENTATION.md) — what to read, invariants, debug workflow, branch/push etiquette.

## Quick start
- Install deps: `npm install`
- Run app: `npm start`

## Known failure modes
See [AGENT_LESSONS.md](AGENT_LESSONS.md) before changing CI, packaging,
Windows/macOS behavior, path grants, SVG geometry, or `.mxl` handling.

## Project layout
- `src/main/` Electron main process (window, IPC, menu).
- `src/preload.js` Preload bridge for renderer IPC.
- `src/renderer/` UI (HTML/CSS/JS).
- `third_party/` External tooling for import/export.

## Hard constraints / invariants
- Prefer tolerant-read / strict-write behavior: it should be easy to scan/search, and hard to corrupt user data.
- File writes must be safe: use atomic replace where possible (write temp + rename), with retries for platform quirks.
- Avoid “clever” abstractions. Keep state ownership clear (single source of truth) and changes auditable.
- Throttle UI progress updates; do not spam the renderer with high-frequency status events.

## Conventions
- Keep changes small and focused; avoid introducing new dependencies unless needed.
- Prefer plain JavaScript and simple utilities over abstractions.
- Maintain existing menu action strings and IPC message names.

## Import/export prerequisites
- Frozen `abc2xml`/`xml2abc` executables in `third_party/converters/<platform>/` (build with `npm run converters:build`; Python + PyInstaller are build-time only).
- `abc2abc` binary from abcMIDI on PATH for `abc2abc` transforms.

## Tests
- Fast gate: `npm run test:quick` (all code harnesses through `tests/run-all.mjs`).
- Full gate: `npm run test:release-preflight` before a release.
- UI-only: `npm test` (needs a display) or a single `test:*` script.
- Lint: `npm run lint`; formatting: `npm run format:check`.
- When changing file operations (rename/move/write), also test:
  - read-only file / permission errors
  - file modified on disk between index and write
  - paths with spaces and non-ASCII characters

## Quick workflow reference
For day-to-day commands (dev + release), “what we commit”, and important debug flags, see:
- [WORKFLOW.md](WORKFLOW.md)
