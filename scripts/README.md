# Scripts overview

Quick usage (no arguments):
- Local AppImage staging: `bash scripts/build_appimage_local.sh`
- Release AppImage (check frozen converters + build + appimagetool): `bash scripts/build_appimage_release.sh`
- Shareable context packet (chat exports + debug dumps): `node scripts/context-pack.mjs`

Local-only scripts:
- Put personal scripts with hardcoded paths under `scripts/local/` (gitignored).
  - Examples: `scripts/local/run.sh`, `scripts/local/get_recents.sh` (kept out of GitHub).

Details:
- `build_appimage_local.sh` stages an AppDir for local testing (expects frozen converters under `third_party/converters/linux-x64/`).
- `build_appimage_release.sh` verifies the frozen converters, builds the AppDir, then runs appimagetool at `../appimagetool/appimagetool-x86_64.AppImage` to generate the final AppImage.
- `build_appimage.sh` is the AppDir staging script used by the other two scripts; it embeds the frozen `abc2xml`/`xml2abc` executables.
- `build_converters.mjs` freezes the upstream Python converter scripts with PyInstaller and requires `third_party/converters/sources.lock.json`.
- `apply_converter_update.mjs` updates converter sources through a version/license gate and refreshes the source lock.
- `verify_converters.mjs` compares frozen output with the Python sources byte-for-byte.
- `converter_goldens.mjs` checks old-vs-new converter behavior against committed goldens (`--update` accepts changes).
- `check_converters.mjs` verifies the source lock, converter hashes and version probes before packaging.
- `check_license_files.mjs` verifies the license registry/texts and packaging assumptions; `after_pack_license_check.cjs` verifies the files inside packed `app.asar` and the Chromium notice bundle.
- `abc2svg_runtime.mjs apply --archive <zip> --verify` applies a pinned abc2svg runtime transactionally and restores the previous runtime/config/patches if any harness fails.
- `install_icons.sh` installs desktop icons for local dev.
- `context-pack.mjs` generates a single Markdown file ([kitchen/context.md](../kitchen/context.md) by default) with repo state + recent `kitchen/chat-exports/` and `kitchen/debug_dumps/` artifacts for sharing.
- Local runner scripts live under `scripts/local/` (gitignored).
- `transpose_tests.mjs` is a local utility for transpose tests.
