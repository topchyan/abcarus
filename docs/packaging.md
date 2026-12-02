# Packaging (Windows/macOS/Linux)

ABCarus supports:
- Linux: AppImage via scripts under `scripts/`
- Windows/macOS: `electron-builder` (run on the target OS)

## Frozen converters

MusicXML import/export uses frozen `abc2xml`/`xml2abc` executables, not a
bundled Python runtime. Build them on the target OS before packaging:

```sh
python -m pip install pyinstaller==6.22.3
npm run converters:build -- --verify
npm run converters:check
```

The converters are unpacked from `app.asar` through `asarUnpack`, and the Linux
AppImage script copies `third_party/converters/linux-x64/` into the AppDir.
See [docs/converters.md](converters.md) for details, platform keys, and licensing.

## Windows (NSIS)

Run on Windows:
- `npm install`
- `npm run converters:build -- --verify`
- `npm run dist:win`

Output: `dist/electron-builder/`

## macOS (DMG)

Run on macOS:
- `npm install`
- `npm run converters:build -- --verify`
- `npm run dist:mac`

Output: `dist/electron-builder/`

Minimum supported macOS:
- ABCarus sets `build.mac.minimumSystemVersion` to 10.15.0.

Note: DMG signing/notarization is not configured here; add it when preparing public releases.

## Linux (AppImage)

Run on Linux:
- `npm install`
- `npm run converters:build -- --verify`
- `bash scripts/build_appimage_release.sh`

Output: `dist/appimage/ABCarus-x86_64.AppImage`

The AppImage staging script runs `scripts/check_converters.mjs` and fails if the
frozen executables are missing or do not match their manifest.
