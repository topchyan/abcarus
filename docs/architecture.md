# Architecture and Data Flow

This document explains how ABCarus is structured, with references to the main modules.

## Process model
ABCarus is an Electron app with a main process and a renderer process:
- Main process: window lifecycle, menu, native dialogs, filesystem access, library scanning, conversion backends (`src/main/index.js`, `src/main/ipc.js`, `src/main/menu.js`).
- Renderer process: UI, editor, library interactions, rendering, playback, and feature logic (`src/renderer/renderer.js`).
- Preload bridge: safe IPC surface for the renderer (`src/preload.js`).

## Main process responsibilities
`src/main/index.js`:
- Creates the `BrowserWindow` and loads `src/renderer/index.html`.
- Controls application state (recent items and settings) and persists it to the single `abcarus-profile.json` profile.
- Scans folders and parses `.abc` files into tunes (tune boundaries and metadata).
- Provides printing and PDF export using Electron's printing APIs.

`src/main/ipc.js`:
- Defines IPC handlers for file dialogs, filesystem I/O, library scan, print/export, and conversions.
- Wraps conversion backends and returns structured error payloads to the renderer.

`src/main/menu.js`:
- Defines the native application menu, keyboard shortcuts, and menu actions.
- Sends menu actions to the renderer via `menu:action` IPC.

### File access guard

The renderer is treated as untrusted, so every renderer-supplied path crosses
`src/main/path_guard.js` before it reaches the filesystem:

- `pathGuard.check()` runs in the `file:*`, `library:parse-file`,
  `templates:open-file` and `chordpro:pdf` handlers and returns
  `EACCES_GUARDED` for anything outside the allowed roots.
- Roots and single-file grants come from explicit user actions (open/save
  dialogs, CLI or recent files, library folders) and from settings folders.
  `primePathGuard()` seeds them at startup and `refreshPathGuardForSettings()`
  re-seeds them when a path-bearing setting changes, so a newly configured
  Templates or Set List folder works without a restart.
- Main-side stores that write a renderer-supplied path must guard at the IPC
  boundary themselves: the Set List sync store writes with plain `fs`, so
  `set-list-sync:publish` validates the target and `set-list-sync:list` grants
  the files it reports.
- Adding a new file flow means adding its grant (or its `guardedPath()` call);
  otherwise it fails with `EACCES_GUARDED`. `devtools/security_harness` asserts
  the guard runs before the first filesystem call in each handler.

## Renderer process responsibilities
`src/renderer/renderer.js`:
- Creates the CodeMirror editor, handles shortcuts, and tracks dirty state.
- Manages the library view (grouping, selection, filtering, context menus).
- Performs render pipeline with abc2svg and manages the SVG output.
- Drives playback using abc2svg's `snd-1.js` and soundfont data.
- Implements file operations (save/append, save-as, move/copy/delete tunes).

`src/renderer/settings.js`:
- Settings modal logic and UI state.
- Sends settings updates to the main process for persistence.

`src/renderer/index.html`, the ordered `src/renderer/styles/*.css` source modules,
and their generated `src/renderer/style.css` runtime bundle:
- UI structure and styling for panes, modals, and editor/render layout.

## Preload bridge
`src/preload.js` exposes a small API to the renderer:
- Dialogs (open/save/confirm).
- File I/O, library scanning, and printing.
- Conversion endpoints for MusicXML import/export.
- Settings access and updates.

The renderer does not access Node APIs directly; it uses these IPC methods.

## Key data flows

### Library scan and tune index
1. Renderer asks to scan a folder: `window.api.scanLibrary`.
2. Main process recursively discovers `.abc` files and parses each into tunes (`scanLibrary` and `buildTunesFromContent`).
3. Renderer receives a library index (`{ root, files: [{ path, tunes }] }`) and renders the tree.

### Tune selection and editing
1. Renderer loads the tune slice using offsets and displays it in the editor.
2. Changes set the document as dirty and trigger re-render.
3. Saving either replaces the tune in-place (if loaded from a file) or appends a new tune to the active file.

### Rendering pipeline
1. Renderer uses abc2svg (`third_party/abc2svg/abc2svg-1.js`) to convert ABC to SVG.
2. Errors and warnings are collected into the sidebar error panel.
3. Annotations create SVG rectangles that map note positions back to source indices.

### Playback pipeline
1. Soundfont data is streamed over the `abcarus-sf2://` protocol and cached for the abc2svg player.
2. The abc2svg player (`snd-1.js`) is fed the parsed tune.
3. Playback events highlight notes in both the SVG and editor.
4. The prepared payload (sanitized ABC, offsets, native play-beats) is cached under
   a key produced by `buildPlaybackDocument()` in
   `src/renderer/playback/playback_payload_controller.js`. The same key is
   compared before Play, so an unchanged tune resumes without a re-parse.

#### Drums / velocity notes (roadmap)
- Drum velocity controls were prototyped but are **deferred** for now: missing drum sounds were traced to the selected `.sf2` (coverage), and switching soundfonts addressed the immediate gap.
- We expect upcoming abc2svg improvements (Jef Moine) to change/expand drum handling; revisit `Drum velocity` settings only after that lands, to avoid locking into a UI model that may diverge.

### Import/export pipeline
- Import MusicXML/MXL: main process runs `xml2abc.py`, returns ABC to the renderer.
- Import MIDI (experimental): main process supports two backends:
  - bundled `third_party/midi2abc/midi2abc.mjs` (default),
  - optional `third_party/midi2xml/midi2xml.py (music21) -> MusicXML -> xml2abc` pipeline (configured in Settings, with fallback to bundled backend if dependencies are unavailable).
- Export MusicXML: main process runs `abc2xml.py` on the current editor buffer.
- Native transforms (renderer) perform in-place ABC rewriting.

## External dependencies and upgrade points
Bundled tools are in `third_party/`:
- `abc2svg` for rendering and playback.
- `abc2xml` and `xml2abc` for conversion.
- MusicXML conversion tools (abc2xml/xml2abc) executed via a bundled Python runtime.
- Soundfonts (`third_party/sf2/`).

Upgrading these components may require updates to:
- Script paths and load logic (`src/main/conversion/index.js`).
- Rendering or playback APIs in `src/renderer/renderer.js`.

## Limitations visible in code
- No automated end-to-end UI test suite (manual QA is required).
- Packaging/build is currently focused on Linux AppImage via scripts under `scripts/` and a tagged GitHub Release workflow.
- Single-window UI; no session restoration beyond saved recents/settings.

## Architecture decision records (ADRs)
- [docs/adr/ADR-0001-library-store-renderer-library-service-main.md](adr/ADR-0001-library-store-renderer-library-service-main.md)
- [docs/adr/ADR-0002-incremental-full-scan-gated.md](adr/ADR-0002-incremental-full-scan-gated.md)
