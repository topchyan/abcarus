# Third-Party License Registry

This file is the component-level registry for ABCarus distributions. It does
**not** replace the full license texts in `LICENSES/`; it records provenance,
obligations and open questions. ABCarus first-party source remains under the
MIT license in [LICENSE](LICENSE); third-party components keep their own
licenses.

> Status: compliance inventory, not legal advice. Items marked **UNRESOLVED**
> are not represented as cleared.

## 1. Component registry

| Component | Version / source | License | Local files / evidence | Obligations / status |
|---|---|---|---|---|
| ABCarus first-party | this repository | MIT | `LICENSE`, `package.json` | Keep copyright/permission notice. |
| abc2svg | v1.23.7 (2026-11-30) | LGPL-3.0-or-later | `third_party/abc2svg/abc2svg-1.js`, `COPYING.LESSER`, `core/license` | Keep LGPL text/notices; provide source. Core is LGPL3+; `MIT.txt` scope is undocumented. |
| abc2svg `Scc1t2` samples | bundled | **UNRESOLVED** | `third_party/abc2svg/Scc1t2/*` | No separate license file; upstream credits HammerSound. See `LICENSES/Scc1t2-UNRESOLVED.txt`. |
| abc2xml.py | VERSION 118 (Mercurial rev 269) | LGPL; exact version not named | `third_party/abc2xml/abc2xml.py` | Willem Vree supplied this LGPL snapshot and permitted MIT-distribution use on 2026-12-06. Full LGPL-2.1 and LGPL-3.0 texts included; exact LGPL version still needs confirmation. |
| xml2abc.py | VERSION 117 (Mercurial rev 177) | LGPL; exact version not named | `third_party/xml2abc/xml2abc.py` | Same permission/provenance as abc2xml. |
| Frozen converters | built from 118/117 | Derived from above | `third_party/converters/`, `third_party/converters/sources.lock.json` | `sources.lock.json` pins versions/hashes; source is in the repository; PyInstaller/Python notices included. |
| midi2abc | bundled | MIT | `third_party/midi2abc/LICENSE`, `LICENSES/midi2abc-MIT.txt` | Keep MIT text/attribution. |
| Tabulator | 6.3.1 | MIT | `third_party/tabulator/LICENSE`, `LICENSES/Tabulator-MIT.txt` | Keep MIT text. |
| CodeMirror | vendored 6.x build | MIT | `third_party/codemirror/cm.js`, `VERSION.txt`; full text in `LICENSES/CodeMirror-MIT.txt` | Keep MIT text/attribution. |
| qrcodejs | bundled | MIT | `third_party/qrcodejs/LICENSE`, `LICENSES/qrcodejs-MIT.txt` | Keep MIT text. |
| armenian-transliteration | 3.0.0 | ISC | `third_party/armenian-transliteration/LICENSE`, `LICENSES/armenian-transliteration-ISC.txt` | Keep ISC notice. |
| Lucide UI icons | bundled SVGs | ISC | `assets/icons/ui/*.svg`, full text in `LICENSES/Lucide-ISC.txt` | Keep ISC copyright/notice. |
| TimGM6mb.sf2 | v1.1, 5.7 MB | GPL-2.0-only per Debian/MuseScore; PD claim **UNRESOLVED** | `third_party/sf2/TimGM6mb.sf2`, `LICENSES/TimGM6mb-NOTICE.txt` | Full GPLv2 text included. Standalone SF2 data file; aggregation argument is not a legal conclusion. Author’s site has no license text and serves the older broken v1.0. Dell’s “GPL-2, GPL-3+” listing is the Debian package split (SF2 = GPL-2; `debian/*` = GPL-3+), not a dual license for the SF2. |
| Notation fonts | Bravura/Petaluma/Leland/MuseJazz | SIL OFL 1.1 | `assets/fonts/notation/*`, `LICENSES/OFL-1.1.txt` | Unmodified files remain OFL; keep OFL notice. Separate data files, not app code. |
| Golden Age | OFL 1.1, Reserved Font Name | OFL 1.1 | `LICENSES/OFL-1.1-GoldenAge.txt` | Keep reserved-name notice. |
| Ekmelos | OFL 1.1, Reserved Font Name | OFL 1.1 | `LICENSES/OFL-1.1-Ekmelos.txt` | Keep reserved-name notice. |
| DejaVu Sans Mono | bundled | Bitstream Vera / DejaVu | `LICENSES/Bitstream-Vera.txt` | Keep copyright/trademark notice. |
| Noto Sans Mono | bundled | SIL OFL 1.1 | `assets/fonts/editor/noto-sans-mono/OFL.txt`, `LICENSES/Noto-OFL-1.1.txt` | Keep OFL notice. |
| PyInstaller bootloader | 6.22.3 | GPL-2.0-or-later with bootloader exception | `LICENSES/PyInstaller-exception.txt` | Exception permits bundled applications; keep notice. |
| Python runtime | embedded in converters | PSF-2.0 | `LICENSES/PSF-2.0.txt` | Keep PSF notice. |
| Electron | 43.x | MIT | `node_modules/electron/LICENSE`, `LICENSES/Electron-MIT.txt` | Keep MIT notice. |
| Chromium / Node.js | bundled by Electron | MIT + third-party notices | `LICENSES.chromium.html` in packaged artifacts | Verify the Chromium notice bundle ships in every artifact. |

## 2. Unresolved items

These are explicitly **not** represented as cleared:

1. **abc2xml/xml2abc LGPL version.** The source headers do not name a version.
   Willem Vree supplied the 118/117 (Mercurial 269/177) LGPL snapshots and
   permitted MIT-distribution use on 2026-12-06; the exact LGPL version still
   needs confirmation. The 271/179 sources/license also remain unconfirmed.
2. **abc2svg `Scc1t2` samples.** No separate license in the vendored tree; ask
   upstream or remove the samples from the distributed build.
3. **TimGM6mb.** GPL-2.0-only per Debian/MuseScore; a third-party Musical
   Artifacts upload marks the same v1.1 as Public Domain, but it is not an
   author confirmation. The “SF2 is its own source” statement is an assumption,
   not established; the original source materials/tools are unknown.
4. **Lucide attribution.** The icons are ISC; the full notice is now included,
   but the exact upstream Lucide version should be recorded when known.

## 3. Source availability

- abc2svg source: vendored under `third_party/abc2svg/`; LGPL text included.
- abc2xml/xml2abc source: vendored `.py` files; frozen builds are generated from
  them by `scripts/build_converters.mjs`. The source is part of the repository
  and release source archives.
- TimGM6mb: the SF2 file is shipped as a data file; GPLv2 text/notice is
  included. The preferred-form/source question remains unresolved.
- PyInstaller/Python: license texts included; build scripts and versions are in
  `third_party/converters/sources.lock.json`.
- Electron/Chromium: use the notice bundle produced by Electron packaging.

## 4. Packaging

- `package.json` `build.files` includes the repository files; `LICENSES/`,
  `NOTICE.md` and `THIRD_PARTY_LICENSES.md` must be present in the app payload.
- `scripts/build_appimage.sh` copies `NOTICE.md`, `THIRD_PARTY_LICENSES.md` and
  `LICENSES/` into the AppDir explicitly (the generic `*.md` exclusion would
  otherwise drop them).
- `scripts/check_license_files.mjs` verifies the required files and packaging
  assumptions; it runs in `test:release-preflight`.
- Electron/Chromium’s `LICENSES.chromium.html` is generated by the Electron
  packaging; verify it is present in Windows/macOS/Linux artifacts.

## 5. Maintenance

When adding or updating a vendored component:

1. record its exact version/source and license in this registry;
2. add the full license text to `LICENSES/` if not already present;
3. update `NOTICE.md` attribution if the component is user-visible;
4. run `npm run test:license-files` and `npm run test:release-preflight`;
5. never replace an unresolved license with an assumption.
