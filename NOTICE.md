# Third-Party Notices

This project includes third-party software components.

---

## abc2svg

ABCarus uses **abc2svg** for rendering and basic playback of ABC notation.

- Project: abc2svg
- Author: Jean-François Moine
- License: GNU Lesser General Public License (LGPL)
- Website: https://chiselapp.com/user/moinejf/repository/abc2svg

abc2svg is used as an external library.

Local patches:
- `third_party/abc2svg/abc2mid`: load `util/drum.js` to avoid a crash when generating MIDI from tunes that use `%%MIDI drum*`.

---

## abc2xml

ABCarus includes **abc2xml** for converting ABC to MusicXML.

- Project: abc2xml
- Author: Willem G. Vree
- License: GNU Lesser General Public License (LGPL)
- Website: https://wim.vree.org/svgParse/abc2xml.html

abc2xml is used as an external tool.

---

## xml2abc

ABCarus includes **xml2abc** for converting MusicXML to ABC.

- Project: xml2abc
- Author: Willem G. Vree
- License: GNU Lesser General Public License (LGPL)
- Website: https://wim.vree.org/svgParse/xml2abc.html

xml2abc is used as an external tool.

---

## midi2abc

ABCarus includes **midi2abc** for experimental MIDI to ABC import.

- Project: midi2abc
- Author: marmooo
- License: MIT License
- Website: https://github.com/marmooo/midi2abc

Upstream attribution notes:
- Tone.js (MIT): https://github.com/Tonejs/Tone.js
- Magenta.js (Apache-2.0): https://github.com/magenta/magenta-js

---

## PyInstaller / Python runtime (frozen converters)

ABCarus ships `abc2xml` and `xml2abc` as frozen single-file executables built
with PyInstaller. The Python interpreter is embedded in those executables; it is
not a separate bundled runtime.

- Project: Python
- License: Python Software Foundation License (PSF)
- License file: `third_party/converters/PYTHON-LICENSE.txt`
- Website: https://www.python.org/

- Project: PyInstaller
- License: GPL-2.0-or-later with the PyInstaller bootloader exception
- Website: https://pyinstaller.org/

---

## SoundFonts (SF2)

ABCarus ships one SF2 soundfont for playback. Licensing varies by file.

### TimGM6mb (TimGM6mb.sf2)
- Author: Tim Brechbill
- Website: https://timbrechbill.com/saxguru/
- License: GNU General Public License (GPL)
- Note: MuseScore 1.0 shipped with this soundfont

If you need full attribution or exact licensing terms for any SF2 file, refer to
the original distribution sources.

---

## Notation fonts (SMuFL)

ABCarus may ship additional notation/text fonts for abc2svg rendering.

Included fonts (SIL Open Font License 1.1 / OFL):
- Bravura / BravuraText — Steinberg / SMuFL project
- Petaluma / PetalumaText / PetalumaScript — Steinberg
- Leland / LelandText — MuseScore
- MuseJazz / MuseJazzText — MuseScore
- Golden Age — Don Rice (curated by Ben Byram-Wigfield)
- Ekmelos — Thomas Richter

License:
- SIL Open Font License 1.1
- License text: `assets/fonts/notation/OFL.txt`
  - Golden Age license text: `assets/fonts/notation/LICENSE-GOLDEN-AGE.txt` (Reserved Font Name applies)
  - Ekmelos license text: `assets/fonts/notation/LICENSE-EKMELOS.txt` (Reserved Font Name applies)

These fonts are bundled for rendering only; they are not sold separately.

---

## Editor fonts

ABCarus ships DejaVu Sans Mono so ABC notation and Armenian lyrics use the
same monospaced character grid on every supported platform.

- Project: DejaVu fonts
- Website: https://dejavu-fonts.github.io/
- License: Bitstream Vera / DejaVu Fonts license
- License text: `assets/fonts/editor/dejavu-sans-mono/LICENSE.txt`

---

### Noto Sans Mono
- Copyright: The Noto Project Authors
- License: SIL Open Font License 1.1
- License text: `assets/fonts/editor/noto-sans-mono/OFL.txt`
- Project: https://github.com/notofonts/latin-greek-cyrillic

---

## CodeMirror

ABCarus uses **CodeMirror** as the text editor component.

- Project: CodeMirror
- License: MIT License
- Website: https://codemirror.net/

---

## Tabulator

ABCarus vendors **Tabulator** for tabular UI components.

- Project: Tabulator
- License: MIT License
- Website: https://tabulator.info/

---

## qrcodejs

ABCarus vendors **qrcodejs** for local QR code generation.

- Project: qrcodejs
- Author: davidshimjs
- License: MIT License
- Website: https://github.com/davidshimjs/qrcodejs
- Local files: `third_party/qrcodejs/qrcode.js`, `third_party/qrcodejs/LICENSE`

---

## Electron

This application is built using Electron.

- Project: Electron
- License: MIT License
- Website: https://www.electronjs.org/

---

## Node.js

Electron includes Node.js.

- Project: Node.js
- License: MIT License
- Website: https://nodejs.org/
