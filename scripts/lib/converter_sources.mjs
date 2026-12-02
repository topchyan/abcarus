import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const PINNED_PYINSTALLER = "6.22.3";
export const PINNED_PYTHON = "3.11";
export const LOCK_RELATIVE_PATH = "third_party/converters/sources.lock.json";

export const CONVERTER_DEFS = {
  abc2xml: {
    name: "abc2xml",
    sourceFile: "third_party/abc2xml/abc2xml.py",
    homepage: "https://wim.vree.org/svgParse/abc2xml.html",
  },
  xml2abc: {
    name: "xml2abc",
    sourceFile: "third_party/xml2abc/xml2abc.py",
    homepage: "https://wim.vree.org/svgParse/xml2abc.html",
  },
};

export function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

export function readTextLatin1(filePath) {
  return fs.readFileSync(filePath, "latin1");
}

export function parseVersion(text) {
  const match = String(text || "").match(/^\s*VERSION\s*=\s*(\d+)\s*$/m);
  return match ? match[1] : "";
}

export function compareVersions(left, right) {
  const a = Number.parseInt(String(left), 10);
  const b = Number.parseInt(String(right), 10);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    throw new Error(`Cannot compare versions: ${left} vs ${right}`);
  }
  return a === b ? 0 : a > b ? 1 : -1;
}

export function classifyLicense(text) {
  const header = String(text || "").slice(0, 8000);
  const compact = header.replace(/\s+/g, " ");
  if (/GNU\s+(?:LESSER|LIBRARY)\s+GENERAL\s+PUBLIC\s+LICENSE|LESSER\s+GNU\s+GENERAL\s+PUBLIC\s+LICENSE/i.test(compact)) {
    return { family: "LGPL" };
  }
  if (/GNU\s+AFFERO\s+GENERAL\s+PUBLIC\s+LICENSE|AGPL/i.test(compact)) {
    return { family: "AGPL" };
  }
  if (/GNU\s+GENERAL\s+PUBLIC\s+LICENSE|GPL-?3(?:\.0)?|GPLV3/i.test(compact)) {
    return { family: "GPL" };
  }
  if (/MIT\s+LICENSE/i.test(compact)) {
    return { family: "MIT" };
  }
  return { family: "UNKNOWN" };
}

export function assertAllowedLicense({ converterName, license }) {
  if (license.family === "LGPL") return;
  const hint = license.family === "GPL"
    ? "GPL-family sources cannot be bundled into the MIT-licensed ABCarus distribution. "
      + "Keep the last LGPL versions or obtain a written LGPL/exception from the author."
    : "The license header was not recognized. Refusing to update automatically.";
  throw new Error(`${converterName}: unsupported license (${license.family}). ${hint}`);
}

export function lockPath(repoRoot) {
  return path.join(repoRoot, LOCK_RELATIVE_PATH);
}

export function readLock(repoRoot) {
  const filePath = lockPath(repoRoot);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function writeLock(repoRoot, lock) {
  const filePath = lockPath(repoRoot);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(lock, null, 2)}\n`);
  fs.renameSync(tempPath, filePath);
}

export function readSourceEntry(repoRoot, name) {
  const def = CONVERTER_DEFS[name];
  if (!def) throw new Error(`Unknown converter: ${name}`);
  const absolutePath = path.join(repoRoot, def.sourceFile);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Missing converter source: ${def.sourceFile}`);
  }
  const text = readTextLatin1(absolutePath);
  const version = parseVersion(text);
  if (!version) throw new Error(`${def.sourceFile}: VERSION not found`);
  return {
    name,
    absolutePath,
    sourceFile: def.sourceFile,
    version,
    sha256: sha256File(absolutePath),
    license: classifyLicense(text),
  };
}

export function verifySourcesAgainstLock(repoRoot) {
  const lock = readLock(repoRoot);
  if (!lock) {
    throw new Error(
      `Missing ${LOCK_RELATIVE_PATH}. `
      + "Run `npm run converters:update -- --source-dir <dir> --apply` to create it."
    );
  }
  if (lock.build && lock.build.pyinstaller && lock.build.pyinstaller !== PINNED_PYINSTALLER) {
    throw new Error(
      `${LOCK_RELATIVE_PATH} pins PyInstaller ${lock.build.pyinstaller}, expected ${PINNED_PYINSTALLER}.`
    );
  }
  const entries = {};
  for (const name of Object.keys(CONVERTER_DEFS)) {
    const entry = readSourceEntry(repoRoot, name);
    const locked = lock.converters && lock.converters[name];
    if (!locked) throw new Error(`${LOCK_RELATIVE_PATH}: missing entry for ${name}`);
    if (entry.sha256 !== locked.sha256) {
      throw new Error(
        `${entry.sourceFile} does not match ${LOCK_RELATIVE_PATH}. `
        + "Review the new source, then update it with `npm run converters:update -- ... --apply`."
      );
    }
    if (entry.version !== String(locked.version)) {
      throw new Error(
        `${entry.sourceFile} is VERSION ${entry.version}, lock says ${locked.version}. `
        + `Update ${LOCK_RELATIVE_PATH} before building.`
      );
    }
    if (entry.license.family !== String(locked.license || "")) {
      throw new Error(
        `${entry.sourceFile} license is ${entry.license.family}, lock says ${locked.license || "missing"}.`
      );
    }
    entries[name] = entry;
  }
  return { lock, entries };
}

export function findConverterSource(rootDir, name) {
  const target = `${name}.py`;
  const matches = [];
  const walk = (dir, depth) => {
    if (depth > 8 || matches.length > 20) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "__pycache__") continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(fullPath, depth + 1);
      else if (entry.isFile() && entry.name === target) matches.push(fullPath);
    }
  };
  walk(rootDir, 0);
  if (!matches.length) throw new Error(`No ${target} found under ${rootDir}`);
  matches.sort((a, b) => a.length - b.length || a.localeCompare(b));
  return matches[0];
}

export function sourceMetadata({ source, archiveSha256 = "", retrievedAt, homepage }) {
  return {
    source: String(source || ""),
    archiveSha256: String(archiveSha256 || ""),
    retrievedAt: String(retrievedAt || new Date().toISOString()),
    homepage: String(homepage || ""),
  };
}
