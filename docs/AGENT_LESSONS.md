# Agent Lessons — Known Failure Modes

This is a short, high-signal list of problems that already caused failed builds,
wrong releases, or subtle regressions. Add an entry here when a fix is about a
process/tooling trap rather than ordinary product behavior.

## Build and release

- **Windows checkout can change bytes.** Keep `.gitattributes` at
  `* text=auto eol=lf`; otherwise Git for Windows may produce CRLF, breaking
  `prettier --check`, the `abc2svg` manifest hashes, and regexes that match
  source code. If a test reads a source file, normalize `\r\n` or rely on LF.
- **`npm ci` may not download the Electron binary.** With install scripts
  restricted, run `node node_modules/electron/install.js` explicitly before
  `npx electron --version` or UI smokes.
- **Linux Electron sandbox helper is not setuid after install.** On CI:
  `sudo chown root:root node_modules/electron/dist/chrome-sandbox` and
  `sudo chmod 4755 ...` after downloading Electron, before launching it.
- **Do not hardcode `/tmp` in cross-platform harnesses.** Use
  `os.tmpdir()`; convert file URLs with `fileURLToPath(import.meta.url)`, not
  `new URL(import.meta.url).pathname` (the latter produces `D:\D:\...` on
  Windows).
- **PyInstaller builds do not inherit a UTF-8 console on Windows.** Add a
  PyInstaller runtime hook that reconfigures `sys.stdout`/`sys.stderr` to UTF-8.
  Python-source harnesses should also set `PYTHONUTF8=1`,
  `PYTHONIOENCODING=utf-8`, and `PYTHONLEGACYWINDOWSSTDIO=0`.
- **macOS app bundles may lack the Chromium notice file.** electron-builder does
  not copy `LICENSES.chromium.html` into every macOS layout. `afterPack` copies
  it from `node_modules/electron/dist` into the asar resources directory, then
  verifies it. Do not relax the check without replacing the notice source.
- **Moving a release tag is only acceptable before publishing.** If packaging
  fails after the tag was pushed but before a GitHub Release exists, fix on
  `master`, recreate the annotated tag, force-push it, and verify
  `gh release view`. Never move a published release tag.

## Correctness traps

- **Path guard file grants also grant the parent.** `pathGuard.grantSync(path)`
  uses file semantics and remembers `dirname(path)`. A directory (for example
  `recent:folder`) must use `grantSync(path, { directory: true })`; otherwise
  recording `/tmp` can expose `/`.
- **SVG coordinates are local to each `ownerSVGElement`.** Never combine
  bar/note rectangles from multiple systems into one geometry band lookup.
  Partition or filter by `ownerSVGElement` before nearest-bar/measure logic.
- **MusicXML in `.mxl` may not be UTF-8.** Preserve the extracted bytes
  (`Buffer`) through the temporary-file write; `toString("utf8")` destroys
  UTF-16 BOMs and declared encodings.
- **Atomic-write fsync differs on Windows.** Windows may reject fsync with
  `EPERM`/`EINVAL` even for a writable handle; handle those explicitly instead
  of assuming POSIX behavior.

## Pull requests and review bots

- **Green checks are not a review.** `gh pr checks` does not show inline review
  comments; Codex (or a human) can leave P1/P2 findings while every job is green.
  Read `gh pr view <n> --comments` and
  `gh api repos/<owner>/<repo>/pulls/<n>/comments` before merging.
- **The release agent owns its PR until the release is published.** That means
  checks, review findings, merge, master CI, tag workflow, and at least one
  downloaded artifact + checksum. Do not hand off after opening the PR.
- If a review finding is already in a published release, fix it in a patch
  release and link the finding/PR in the changelog; do not silently rewrite a
  published tag.

## Verification discipline

- `npm run test:quick` is the fast gate; `npm run test:release-preflight` is
  required before a release. Actually build/package the artifact — tests alone
  do not prove that notices or unpacked resources shipped.
- CI is a matrix for a reason: a change can pass Linux and fail Windows/macOS.
  Do not merge on one platform's result if the PR runs a matrix.
- When fixing a review finding, add the smallest regression test that fails
  before the fix and names the invariant (parent grant, SVG scope, MXL bytes).
- Release assets are not verified by the release workflow alone. Download at
  least one artifact, check its SHA-256 against `SHA256SUMS-*`, and inspect the
  packaged payload when licensing changes.

## Licensing

- Do not replace an unresolved license with an assumption. The registry
  (`THIRD_PARTY_LICENSES.md`) marks unresolved items explicitly; keep it that
  way until the author/source confirms.
- License texts must be present both in the repository and in the packaged
  app.asar/AppImage; `test:license-files` covers the source side, `afterPack`
  covers electron-builder output, and the AppImage script stages its own copy.
