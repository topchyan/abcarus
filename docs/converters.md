# Frozen import/export converters

ABCarus converts MusicXML/MXL with `abc2xml` and `xml2abc`. The upstream Python
sources live in `third_party/abc2xml/` and `third_party/xml2abc/`, but the app
executes **frozen single-file executables** built from them. End users do not
need Python installed.

## Why frozen executables

- No system-Python dependency and no large bundled Python distribution (~230 MB even after pruning in the previous release builds).
- Upstream converter sources stay untouched; only the packaging changes.
- Each platform builds its own executable on its own CI runner.
- Output is checked byte-for-byte against the Python source before packaging.

## Platform matrix

| Platform | Directory | Executables |
|---|---|---|
| Linux x64 | `third_party/converters/linux-x64/` | `abc2xml`, `xml2abc` |
| macOS Intel | `third_party/converters/darwin-x64/` | `abc2xml`, `xml2abc` |
| macOS Apple Silicon | `third_party/converters/darwin-arm64/` | `abc2xml`, `xml2abc` |
| Windows x64 | `third_party/converters/win-x64/` | `abc2xml.exe`, `xml2abc.exe` |

Build output is gitignored. A `manifest.json` records the platform, Python and
PyInstaller versions, converter versions, and SHA-256 hashes.

## Building locally

Requirements: Python 3.11+, PyInstaller 6.22.3, and a C toolchain for the
PyInstaller bootloader.

```sh
python3 -m venv .venv-converters
. .venv-converters/bin/activate
python -m pip install pyinstaller==6.22.3
npm run converters:build -- --verify
```

`--verify` runs the Python source and the frozen executable on the same fixtures
(Unicode, microtones, CRLF, multi-tune, batch export) and fails on any byte
difference in stdout, exit code, or generated files.

Build on the oldest OS the artifact must support: frozen executables inherit the
build host's C library (Linux) and deployment target (macOS). Release CI builds
Linux on Ubuntu 22.04 and macOS on the release runners; do not publish a binary
built on a newer distribution than the supported baseline.

Useful commands:

```sh
npm run converters:build              # build only (requires sources.lock.json)
npm run converters:verify             # compare with Python on fixtures
npm run converters:check              # source lock + manifest hashes + --version probes
npm run converters:goldens:check      # compare current sources with committed goldens
npm run converters:goldens:update     # accept intentional output changes
npm run converters:update -- --help   # update sources through the license/version gate
```

## CI

`.github/workflows/converters.yml` runs only when converter-related paths change
(converter sources, runtime, build/update scripts, harnesses, package metadata).
The matrix covers Linux, macOS and Windows: it installs PyInstaller 6.22.3,
builds with `--verify`, checks goldens and runs the converter harnesses. The
regular code-test matrix skips converter round-trips when no binaries are built.

## Packaging

`electron-builder` unpacks `third_party/converters/**` through `asarUnpack`, and
the Linux AppImage staging script copies the same directory into the AppDir.
`predist:*` scripts run `converters:check` first, so a package cannot be built
with missing or stale converters.

## Runtime resolution

The main process looks for the executable in this order:

1. `ABCARUS_CONVERTERS_DIR` (explicit override; useful for tests).
2. Packaged app: `<resources>/app.asar.unpacked/third_party/converters/<platform>/`.
3. Dev tree: `<repo>/third_party/converters/<platform>/`.

If the executable is missing, import/export fails with a clear "Converter not
found" error instead of silently using a different Python.

## Source lock and update gate

The tracked `third_party/converters/sources.lock.json` records the exact source
version, SHA-256, license family and provenance for both converters. `build`
and `check` refuse to run when the sources do not match the lock.

Updates go through `scripts/apply_converter_update.mjs` (dry run by default):

```sh
# one archive containing both abc2xml.py and xml2abc.py
npm run converters:update -- --archive /path/or/https-url.zip --apply

# two individual .py files / archives / URLs
npm run converters:update -- --abc2xml <src> --xml2abc <src> --apply

# a directory containing both sources
npm run converters:update -- --source-dir /path/to/sources --apply
```

For a transactional update, add `--verify`:

```sh
npm run converters:update -- --archive <src> --apply --verify --python python3
```

`--verify` runs `converters:build --verify`, `converters:check`,
`converters:goldens:check`, `test:converters` and `test:musicxml-batch`. If any
step fails, the previous sources, `sources.lock.json` and platform binaries are
restored automatically. It is strict by design: a behavior change in the new
upstream version makes `goldens:check` fail and rolls the update back. For an
intentional behavior change, first run without `--verify`, review and accept the
goldens, then run the checks manually.

The gate rejects:

- a version lower than the locked one (no accidental rollback);
- GPL, AGPL, or unrecognized license headers (ABCarus is MIT; LGPL is required);
- archives that contain only Windows executables or no `abc2xml.py`/`xml2abc.py`.

Accepted inputs are `.py` files, `.zip` archives, directories, or `https://`
URLs. `--apply` writes both sources and the lock; it does not commit or build.
After a non-transactional `--apply`, run:

```sh
npm run converters:build -- --verify
npm run converters:goldens:check
npm run test:converters
npm run test:musicxml-batch
```

Willem Vree supplied the LGPL snapshots as `abc2xml@269.py` (VERSION 118) and
`xml2abc@177.py` (VERSION 117) on 2026-12-06. The author's site still offers
Windows `.exe` archives for 271/179; their Python sources are not available
there. The update tool refuses archives without Python sources, so do not pull
a stale GitHub mirror as a substitute. The attached snapshot used a different
version scheme (268/177 -> 118/117); after reviewing the diff, the updater
accepts the decrease with `--allow-version-decrease`.

## Golden regression (old vs new)

`devtools/converters_harness/golden/` stores the 118/117 output for the four
fixtures. `converters:goldens:check` runs the current Python sources against
those files; any behavior change is printed with the differing line and the
actual output is written under `kitchen/tools/converter-goldens/actual/`.

If the change is intentional:

1. review the diff;
2. run `npm run converters:goldens:update`;
3. commit the updated `golden/` files together with the source update.

This is separate from `--verify`: `--verify` checks that freezing preserved the
*current* source behavior, while the goldens catch behavior changes coming from
a new upstream version.

## Licensing

- `abc2xml` and `xml2abc`: LGPL, as declared in their source headers (the
  header does not name a specific LGPL version). Sources and licenses remain in
  `third_party/abc2xml/` and `third_party/xml2abc/`.
- PyInstaller bootloader: GPL-2.0 with the upstream exception that permits
  distributing bundled applications.
- Embedded Python runtime: Python Software Foundation License, preserved in
  `third_party/converters/PYTHON-LICENSE.txt`.

Because the LGPL converters are embedded in a single-file executable, review
the LGPL relinking/source-offer obligations before a public binary release. The
sources, licenses, build scripts and PyInstaller version are all published in
this repository to keep that review straightforward.

## Upgrading a converter

1. Obtain the new Python sources (`.py`/ZIP/dir) from the author.
2. Dry-run: `npm run converters:update -- --archive <src>` (or explicit sources).
3. Apply: add `--apply`; review the printed version/license summary.
4. Build and verify: `npm run converters:build -- --verify`.
5. Check goldens: `npm run converters:goldens:check`; review and accept changes.
6. Run `npm run test:converters` and `npm run test:musicxml-batch`.
7. Commit the two sources, `sources.lock.json` and any accepted goldens; build
   artifacts stay untracked.
