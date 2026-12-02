#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const REQUIRED = [
  "LICENSE",
  "NOTICE.md",
  "THIRD_PARTY_LICENSES.md",
  "LICENSES/GPL-2.0-only.txt",
  "LICENSES/GPL-3.0.txt",
  "LICENSES/LGPL-2.1.txt",
  "LICENSES/LGPL-3.0.txt",
  "LICENSES/MIT.txt",
  "LICENSES/ISC.txt",
  "LICENSES/Tabulator-MIT.txt",
  "LICENSES/qrcodejs-MIT.txt",
  "LICENSES/midi2abc-MIT.txt",
  "LICENSES/armenian-transliteration-ISC.txt",
  "LICENSES/Noto-OFL-1.1.txt",
  "LICENSES/OFL-1.1.txt",
  "LICENSES/PSF-2.0.txt",
  "LICENSES/Bitstream-Vera.txt",
  "LICENSES/PyInstaller-exception.txt",
  "LICENSES/Electron-MIT.txt",
  "LICENSES/Lucide-ISC.txt",
  "LICENSES/CodeMirror-MIT.txt",
  "LICENSES/OFL-1.1-GoldenAge.txt",
  "LICENSES/OFL-1.1-Ekmelos.txt",
  "LICENSES/TimGM6mb-NOTICE.txt",
  "LICENSES/abc2xml-xml2abc-NOTICE.txt",
  "LICENSES/Scc1t2-UNRESOLVED.txt",
];

const PHRASES = {
  "LICENSES/GPL-2.0-only.txt": /GNU GENERAL PUBLIC LICENSE/i,
  "LICENSES/GPL-3.0.txt": /Version 3, 29 June 2007/i,
  "LICENSES/LGPL-2.1.txt": /GNU LESSER GENERAL PUBLIC LICENSE/i,
  "LICENSES/LGPL-3.0.txt": /GNU LESSER GENERAL PUBLIC LICENSE/i,
  "LICENSES/MIT.txt": /Permission is hereby granted/i,
  "LICENSES/ISC.txt": /ISC License/i,
  "LICENSES/OFL-1.1.txt": /SIL OPEN FONT LICENSE/i,
  "LICENSES/PSF-2.0.txt": /PYTHON SOFTWARE FOUNDATION LICENSE/i,
  "LICENSES/PyInstaller-exception.txt": /Bootloader Exception/i,
};

const failures = [];

for (const relative of REQUIRED) {
  const absolute = path.join(repoRoot, relative);
  if (!fs.existsSync(absolute)) {
    failures.push(`missing ${relative}`);
    continue;
  }
  const text = fs.readFileSync(absolute, "utf8");
  if (!text.trim()) failures.push(`empty ${relative}`);
  const phrase = PHRASES[relative];
  if (phrase && !phrase.test(text)) failures.push(`${relative}: expected license phrase not found`);
}

const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const files = Array.isArray(pkg.build && pkg.build.files) ? pkg.build.files : [];
if (!files.includes("**/*")) failures.push("package.json build.files must include **/*");
for (const excluded of ["LICENSE", "NOTICE.md", "THIRD_PARTY_LICENSES.md", "LICENSES/**"]) {
  if (files.some((pattern) => pattern === `!${excluded}`)) {
    failures.push(`package.json build.files excludes ${excluded}`);
  }
}
if (!pkg.build || pkg.build.afterPack !== "scripts/after_pack_license_check.cjs") {
  failures.push("package.json build.afterPack must point to scripts/after_pack_license_check.cjs");
}

const appImageScript = path.join(repoRoot, "scripts", "build_appimage.sh");
if (fs.existsSync(appImageScript)) {
  const source = fs.readFileSync(appImageScript, "utf8");
  for (const token of ["NOTICE.md", "THIRD_PARTY_LICENSES.md", "LICENSES"]) {
    if (!source.includes(token)) failures.push(`scripts/build_appimage.sh does not stage ${token}`);
  }
}


if (failures.length) {
  console.error("License file check FAILED:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`License files OK (${REQUIRED.length} required files)`);
