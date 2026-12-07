# Frozen import/export converters

`abc2xml` and `xml2abc` ship as **frozen, self-contained executables** built from the
upstream Python sources in `third_party/abc2xml/` and `third_party/xml2abc/`.
Users do not need Python installed.

## Layout

Build output is per platform and is not committed:

```
third_party/converters/
  README.md
  PYTHON-LICENSE.txt
  <platform>/
    abc2xml[.exe]
    xml2abc[.exe]
    manifest.json
```

Platform keys: `linux-x64`, `darwin-x64`, `darwin-arm64`, `win-x64`.

## Build and verify

Building needs Python 3.11+ and PyInstaller 6.22.3 (the pinned version):

```sh
python3 -m venv .venv-converters
. .venv-converters/bin/activate
python -m pip install pyinstaller==6.22.3
npm run converters:build -- --verify
```

`--verify` runs the Python source and the frozen executable on the same fixtures and
fails if stdout, exit codes, or batch output files differ byte-for-byte.

`third_party/converters/sources.lock.json` records the exact source versions and
hashes. Update sources through the gated updater, not by hand:

```sh
npm run converters:update -- --archive <path|https-url>   # dry run
npm run converters:update -- --archive <path|https-url> --apply --verify
# --verify builds, runs goldens/tests and rolls back on failure
# if upstream changed its version scheme (e.g. 268 -> 118), review the diff and
# add --allow-version-decrease

# non-transactional:
npm run converters:update -- --archive <path|https-url> --apply
npm run converters:build -- --verify
npm run converters:goldens:check
```

At release time each platform builds its own converters on the target runner, then
`npm run converters:check` verifies the source lock and manifest hashes before packaging.

## Licensing

- `abc2xml` (VERSION 118, Mercurial rev 269) and `xml2abc` (VERSION 117,
  rev 177) remain LGPL, as declared in their source headers. Willem Vree
  supplied these snapshots and permitted use in the MIT distribution on
  2026-12-06; the exact LGPL version is still not named in the header.
- Their sources and license files are kept under `third_party/abc2xml/` and
  `third_party/xml2abc/`.
- PyInstaller's bootloader is GPL-2.0 with the upstream exception that permits
  distributing bundled applications.
- The embedded Python runtime is covered by the Python Software Foundation License;
  see `PYTHON-LICENSE.txt`.
