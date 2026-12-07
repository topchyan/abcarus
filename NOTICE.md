# Third-Party Notices

ABCarus first-party source is licensed under the MIT License (see `LICENSE`).
Third-party components remain under their respective licenses.

This file contains attribution. The component-level registry, source/obligation
notes and open questions are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md);
full license texts are in [LICENSES/](LICENSES/).

---

## abc2svg

ABCarus uses **abc2svg** for rendering and playback of ABC notation.

- Author: Jean-François Moine
- License: LGPL-3.0-or-later (`LICENSES/LGPL-3.0.txt`)
- Source: vendored under `third_party/abc2svg/`
- Website: https://chiselapp.com/user/moinejf/repository/abc2svg

Local patches:
- `third_party/abc2svg/abc2mid`: load `util/drum.js` to avoid a crash when
  generating MIDI from tunes that use `%%MIDI drum*`.

The `Scc1t2` sample files bundled with abc2svg have no separate license in the
vendored tree; see `LICENSES/Scc1t2-UNRESOLVED.txt`.

---

## abc2xml and xml2abc

ABCarus includes **abc2xml** and **xml2abc** for MusicXML conversion.

- Author: Willem G. Vree and contributors
- Sources: `third_party/abc2xml/abc2xml.py` (VERSION 118, Mercurial rev 269),
  `third_party/xml2abc/xml2abc.py` (VERSION 117, Mercurial rev 177)
- License: GNU Lesser General Public License; the exact version is
  **unresolved** because the headers do not name it. Both LGPL-2.1 and LGPL-3.0
  texts are included in `LICENSES/`; see
  `LICENSES/abc2xml-xml2abc-NOTICE.txt`.
- Websites: https://wim.vree.org/svgParse/abc2xml.html,
  https://wim.vree.org/svgParse/xml2abc.html

Frozen executables are built from these sources by
`scripts/build_converters.mjs`; the sources remain in the repository.

---

## midi2abc

ABCarus includes **midi2abc** for MIDI to ABC import.

- Author: marmooo
- License: MIT (`third_party/midi2abc/LICENSE`)
- Website: https://github.com/marmooo/midi2abc

Upstream attribution notes:
- Tone.js (MIT): https://github.com/Tonejs/Tone.js
- Magenta.js (Apache-2.0): https://github.com/magenta/magenta-js

---

## Frozen converter runtime (PyInstaller / Python)

ABCarus ships `abc2xml` and `xml2abc` as frozen single-file executables built
with PyInstaller. The Python interpreter is embedded in those executables; it is
not a separate bundled runtime.

- Python: PSF-2.0 (`LICENSES/PSF-2.0.txt`), https://www.python.org/
- PyInstaller: GPL-2.0-or-later with the bootloader exception
  (`LICENSES/PyInstaller-exception.txt`), https://pyinstaller.org/
- Exact build versions: `third_party/converters/sources.lock.json`

---

## SoundFonts (SF2)

### TimGM6mb.sf2

- Author: Tim Brechbill
- File: `third_party/sf2/TimGM6mb.sf2` (v1.1)
- License: **GPL-2.0-only** per Debian/MuseScore documentation
  (`LICENSES/GPL-2.0-only.txt`); see the unresolved PD claim in
  `LICENSES/TimGM6mb-NOTICE.txt`.
- Website: https://timbrechbill.com/saxguru/Timidity.php

This is a standalone SF2 data file, not code linked into ABCarus. No legal
conclusion is made here about aggregation or the preferred form for
modification.

---

## Notation fonts (SMuFL)

Included fonts are distributed under the SIL Open Font License 1.1
(`LICENSES/OFL-1.1.txt`):

- Bravura / BravuraText — Steinberg / SMuFL project
- Petaluma / PetalumaText / PetalumaScript — Steinberg
- Leland / LelandText — MuseScore
- MuseJazz / MuseJazzText — MuseScore
- Golden Age — Don Rice, curated by Ben Byram-Wigfield; Reserved Font Name
  (`LICENSES/OFL-1.1-GoldenAge.txt`)
- Ekmelos — Thomas Richter; Reserved Font Name
  (`LICENSES/OFL-1.1-Ekmelos.txt`)

These fonts are bundled as separate font data files for rendering only; they
are not sold separately.

---

## Editor fonts

- **DejaVu Sans Mono** — Bitstream Vera / DejaVu license
  (`LICENSES/Bitstream-Vera.txt`), https://dejavu-fonts.github.io/
- **Noto Sans Mono** — SIL OFL 1.1
  (`assets/fonts/editor/noto-sans-mono/OFL.txt`),
  https://github.com/notofonts/latin-greek-cyrillic

---

## CodeMirror

ABCarus uses **CodeMirror** as the text editor component.

- License: MIT (`LICENSES/CodeMirror-MIT.txt`)
- Website: https://codemirror.net/

---

## Lucide icons

ABCarus uses **Lucide** SVG icons for toolbar/UI controls.

- License: ISC (`LICENSES/Lucide-ISC.txt`)
- Website: https://lucide.dev/

---

## Tabulator

ABCarus vendors **Tabulator** for tabular UI components.

- License: MIT (`third_party/tabulator/LICENSE`)
- Website: https://tabulator.info/

---

## qrcodejs

ABCarus vendors **qrcodejs** for local QR code generation.

- Author: davidshimjs
- License: MIT (`third_party/qrcodejs/LICENSE`)
- Website: https://github.com/davidshimjs/qrcodejs

---

## Electron and Node.js

ABCarus is built with **Electron**; Electron includes Node.js and Chromium.

- Electron: MIT (`LICENSES/Electron-MIT.txt`), https://www.electronjs.org/
- Node.js: MIT; see the Electron/Chromium notices
- Chromium: third-party notice bundle `LICENSES.chromium.html` in packaged
  artifacts

---

## Open items

The registry marks these as unresolved rather than cleared:

- exact LGPL version of abc2xml/xml2abc 118/117;
- `Scc1t2` sample license;
- TimGM6mb PD claim / preferred source form;
- exact Lucide upstream version.

See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for details.
