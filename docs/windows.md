# Windows x64 notes

## Goal

Support Windows x64 with portable MusicXML import/export without requiring
Python on the user's machine.

## Frozen converters

ABCarus ships frozen `abc2xml.exe` and `xml2abc.exe` built from the upstream
sources in `third_party/abc2xml/` and `third_party/xml2abc/`.

Build them on Windows before packaging:

```powershell
python -m pip install pyinstaller==6.22.3
npm run converters:build -- --verify
npm run converters:check
```

Layout:

- Source (committed): `third_party/abc2xml/abc2xml.py`, `third_party/xml2abc/xml2abc.py`
- Build output (not committed): `third_party/converters/win-x64/abc2xml.exe`, `xml2abc.exe`
- Packaged: `<resources>/app.asar.unpacked/third_party/converters/win-x64/`

## Notes

- ABCarus does not rely on system Python.
- Windows 10+ is required by Electron 43; Windows 7/8/8.1 are not supported.
- Import/export requires the converter executables to be present; packaging
  fails fast through `npm run converters:check`.

See [docs/converters.md](converters.md) for the build/verify workflow and
[docs/packaging.md](packaging.md) for release packaging.
