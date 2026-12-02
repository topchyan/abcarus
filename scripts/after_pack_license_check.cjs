"use strict";

const fs = require("node:fs");
const path = require("node:path");

const REQUIRED_TOP_LEVEL = ["LICENSE", "NOTICE.md", "THIRD_PARTY_LICENSES.md"];

function findFile(root, name, maxDepth = 6) {
  const queue = [{ dir: root, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name === name) return full;
      if (entry.isDirectory() && depth < maxDepth) queue.push({ dir: full, depth: depth + 1 });
    }
  }
  return "";
}

async function afterPack(context) {
  const appOutDir = context && context.appOutDir;
  if (!appOutDir || !fs.existsSync(appOutDir)) {
    throw new Error(`afterPack: appOutDir is missing: ${appOutDir || "(empty)"}`);
  }
  const asarPath = findFile(appOutDir, "app.asar");
  if (!asarPath) throw new Error(`afterPack: app.asar not found under ${appOutDir}`);

  let asar;
  try {
    asar = require("@electron/asar");
  } catch {
    throw new Error("afterPack: @electron/asar is not available; cannot verify license files");
  }
  const entries = asar.listPackage(asarPath).map((entry) => entry.replace(/\\/g, "/").replace(/^\/+/, ""));
  const licenseDir = path.join(__dirname, "..", "LICENSES");
  const required = [
    ...REQUIRED_TOP_LEVEL,
    ...fs
      .readdirSync(licenseDir)
      .filter((name) => name.endsWith(".txt"))
      .map((name) => `LICENSES/${name}`),
  ];
  for (const relative of required) {
    if (!entries.includes(relative)) {
      throw new Error(`afterPack: ${relative} is missing from ${asarPath}`);
    }
  }

  let chromiumNotice = findFile(appOutDir, "LICENSES.chromium.html");
  if (!chromiumNotice) {
    // Electron ships the Chromium notice bundle in its dist directory, but
    // electron-builder does not copy it to every macOS bundle layout.
    const electronDist = path.join(__dirname, "..", "node_modules", "electron", "dist");
    const bundledNotice = findFile(electronDist, "LICENSES.chromium.html");
    if (!bundledNotice) {
      throw new Error(`afterPack: LICENSES.chromium.html is missing under ${appOutDir} and ${electronDist}`);
    }
    const target = path.join(path.dirname(asarPath), "LICENSES.chromium.html");
    fs.copyFileSync(bundledNotice, target);
    chromiumNotice = target;
  }
  console.log(`License payload OK (${required.length} files in app.asar + Chromium notices)`);
}

module.exports = afterPack;
module.exports.default = afterPack;
