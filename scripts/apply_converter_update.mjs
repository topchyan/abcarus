#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  CONVERTER_DEFS,
  PINNED_PYINSTALLER,
  PINNED_PYTHON,
  assertAllowedLicense,
  classifyLicense,
  compareVersions,
  findConverterSource,
  lockPath,
  parseVersion,
  readLock,
  readSourceEntry,
  readTextLatin1,
  sha256File,
  sourceMetadata,
  writeLock,
} from "./lib/converter_sources.mjs";
import { extractZipToDir } from "./lib/zip_reader.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const text = String(argv[i] || "");
    if (!text.startsWith("--")) continue;
    const eq = text.indexOf("=");
    if (eq !== -1) {
      out[text.slice(2, eq)] = text.slice(eq + 1);
      continue;
    }
    const key = text.slice(2);
    const next = argv[i + 1];
    if (next && !String(next).startsWith("--")) {
      out[key] = String(next);
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

function sourceLabel(value) {
  if (/^https:\/\//i.test(value)) return value;
  return `local: ${path.basename(value)}`;
}

function converterPlatformKey() {
  if (process.platform === "win32") return "win-x64";
  if (process.platform === "darwin") return process.arch === "arm64" ? "darwin-arm64" : "darwin-x64";
  if (process.platform === "linux") return "linux-x64";
  throw new Error(`Unsupported platform: ${process.platform}-${process.arch}`);
}

function snapshotState(root) {
  const snapshot = {
    dir: fs.mkdtempSync(path.join(os.tmpdir(), "abcarus-converter-rollback-")),
    files: {},
    lock: null,
    platformDir: path.join(root, "third_party", "converters", converterPlatformKey()),
    platformBackup: null,
  };
  for (const def of Object.values(CONVERTER_DEFS)) {
    const sourcePath = path.join(root, def.sourceFile);
    snapshot.files[def.sourceFile] = fs.existsSync(sourcePath)
      ? { buffer: fs.readFileSync(sourcePath), mode: fs.statSync(sourcePath).mode }
      : null;
  }
  const lockFile = lockPath(root);
  if (fs.existsSync(lockFile)) snapshot.lock = { buffer: fs.readFileSync(lockFile), mode: fs.statSync(lockFile).mode };
  if (fs.existsSync(snapshot.platformDir)) {
    snapshot.platformBackup = path.join(snapshot.dir, "platform");
    fs.cpSync(snapshot.platformDir, snapshot.platformBackup, { recursive: true });
  }
  return snapshot;
}

function restoreState(snapshot) {
  const repoRoot = path.resolve(snapshot.platformDir, "..", "..", "..");
  for (const [relativePath, saved] of Object.entries(snapshot.files)) {
    const absolute = path.join(repoRoot, relativePath);
    if (!saved) {
      fs.rmSync(absolute, { force: true });
      continue;
    }
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, saved.buffer, { mode: saved.mode & 0o777 });
  }
  const lockFile = path.join(repoRoot, "third_party", "converters", "sources.lock.json");
  if (snapshot.lock) {
    fs.mkdirSync(path.dirname(lockFile), { recursive: true });
    fs.writeFileSync(lockFile, snapshot.lock.buffer, { mode: snapshot.lock.mode & 0o777 });
  } else {
    fs.rmSync(lockFile, { force: true });
  }
  if (snapshot.platformBackup) {
    fs.rmSync(snapshot.platformDir, { recursive: true, force: true });
    fs.cpSync(snapshot.platformBackup, snapshot.platformDir, { recursive: true });
  } else {
    fs.rmSync(snapshot.platformDir, { recursive: true, force: true });
  }
  fs.rmSync(snapshot.dir, { recursive: true, force: true });
}

function npmCommand() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

function runNpm(root, args) {
  const result = spawnSync(npmCommand(), args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): npm ${args.join(" ")}`);
  }
}

function runVerification({ root, python }) {
  const buildArgs = ["run", "-s", "converters:build", "--", "--verify"];
  if (python) buildArgs.push("--python", python);
  runNpm(root, buildArgs);
  runNpm(root, ["run", "-s", "converters:check"]);
  const goldenArgs = ["run", "-s", "converters:goldens:check"];
  if (python) goldenArgs.push("--", "--python", python);
  runNpm(root, goldenArgs);
  runNpm(root, ["run", "-s", "test:converters"]);
  runNpm(root, ["run", "-s", "test:musicxml-batch"]);
}

async function downloadToUpd(root, url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Only https:// URLs are accepted, got ${parsed.protocol}`);
  }
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": "ABCarus-converter-updater/1" },
  });
  if (!response.ok) throw new Error(`Download failed (${response.status} ${response.statusText}): ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_DOWNLOAD_BYTES) {
    throw new Error(`Download too large (${buffer.length} bytes): ${url}`);
  }
  const baseName = path.basename(parsed.pathname) || "converter-download";
  const updDir = path.join(root, "third_party", "_upd");
  fs.mkdirSync(updDir, { recursive: true });
  const target = path.join(updDir, `converter-${Date.now()}-${baseName.replace(/[^\w.-]+/g, "_")}`);
  fs.writeFileSync(target, buffer);
  return { path: target, label: url, sha256: sha256File(target) };
}

async function materializeInput(value, root, tempDir) {
  let localPath = value;
  let label = sourceLabel(value);
  let downloadedSha = "";
  if (/^https:\/\//i.test(value)) {
    const downloaded = await downloadToUpd(root, value);
    localPath = downloaded.path;
    label = downloaded.label;
    downloadedSha = downloaded.sha256;
  } else {
    localPath = path.resolve(value);
  }
  const stat = fs.statSync(localPath);
  if (stat.isDirectory()) {
    return { dir: localPath, label, archiveSha256: downloadedSha };
  }
  if (localPath.toLowerCase().endsWith(".py")) {
    return { file: localPath, label, archiveSha256: downloadedSha };
  }
  if (localPath.toLowerCase().endsWith(".zip")) {
    const extracted = fs.mkdtempSync(path.join(tempDir, "zip-"));
    extractZipToDir(localPath, extracted);
    return { dir: extracted, label, archiveSha256: downloadedSha || sha256File(localPath) };
  }
  throw new Error(`Unsupported source (expected .py, .zip, or directory): ${value}`);
}

function resolveCandidate({ name, prepared, explicit }) {
  if (explicit) {
    if (prepared.file) {
      if (path.basename(prepared.file) !== `${name}.py`) {
        throw new Error(`Expected ${name}.py, got ${path.basename(prepared.file)}`);
      }
      return { file: prepared.file, label: prepared.label, archiveSha256: prepared.archiveSha256 };
    }
    return {
      file: findConverterSource(prepared.dir, name),
      label: prepared.label,
      archiveSha256: prepared.archiveSha256,
    };
  }
  if (prepared && prepared.dir) {
    return {
      file: findConverterSource(prepared.dir, name),
      label: prepared.label,
      archiveSha256: prepared.archiveSha256,
    };
  }
  throw new Error(`No source provided for ${name}. Use --${name} <path|url> or --archive <path|url>.`);
}

function inspectCandidate(name, candidate) {
  const text = readTextLatin1(candidate.file);
  const version = parseVersion(text);
  if (!version) throw new Error(`${candidate.file}: no VERSION marker found`);
  const license = classifyLicense(text);
  assertAllowedLicense({ converterName: name, license });
  return {
    name,
    file: candidate.file,
    label: candidate.label,
    archiveSha256: candidate.archiveSha256 || "",
    version,
    license,
    sha256: sha256File(candidate.file),
  };
}

function atomicCopy(sourceFile, targetFile) {
  const tempFile = `${targetFile}.${process.pid}.${Date.now()}.tmp`;
  fs.copyFileSync(sourceFile, tempFile);
  fs.chmodSync(tempFile, 0o644);
  fs.renameSync(tempFile, targetFile);
}

function buildUpdatedLock({ root, updates }) {
  const existing = readLock(root) || {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    build: { python: PINNED_PYTHON, pyinstaller: PINNED_PYINSTALLER },
    converters: {},
  };
  const lock = {
    ...existing,
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    build: {
      ...(existing.build || {}),
      python: existing.build && existing.build.python ? existing.build.python : PINNED_PYTHON,
      pyinstaller: PINNED_PYINSTALLER,
    },
    converters: { ...(existing.converters || {}) },
  };
  for (const update of updates) {
    const def = CONVERTER_DEFS[update.name];
    lock.converters[update.name] = {
      version: update.version,
      sourceFile: def.sourceFile,
      sha256: update.sha256,
      license: update.license.family,
      licenseNote: "Header declares the Lesser GNU General Public License.",
      upstream: sourceMetadata({
        source: update.label,
        archiveSha256: update.archiveSha256,
        retrievedAt: new Date().toISOString(),
        homepage: def.homepage,
      }),
    };
  }
  return lock;
}

export async function applyConverterUpdate({
  root = repoRoot,
  archive,
  sourceDir,
  explicit = {},
  apply = false,
  allowSameVersion = false,
  allowVersionDecrease = false,
  verify = false,
  verifyRunner = null,
  python = "",
  tempRoot = os.tmpdir(),
} = {}) {
  if (verify && !apply) throw new Error("--verify requires --apply");
  const tempDir = fs.mkdtempSync(path.join(tempRoot, "abcarus-converter-update-"));
  let snapshot = null;
  let wrote = false;
  try {
    const preparedArchive = archive
      ? await materializeInput(archive, root, tempDir)
      : null;
    let preparedDir = null;
    if (sourceDir) {
      preparedDir = { dir: path.resolve(sourceDir), label: `local dir: ${path.basename(sourceDir)}`, archiveSha256: "" };
    }
    const preparedExplicit = {};
    for (const name of Object.keys(CONVERTER_DEFS)) {
      if (explicit[name]) preparedExplicit[name] = await materializeInput(explicit[name], root, tempDir);
    }

    const updates = [];
    for (const name of Object.keys(CONVERTER_DEFS)) {
      const explicitPrepared = preparedExplicit[name];
      const sharedPrepared = preparedDir || preparedArchive;
      if (!explicitPrepared && !sharedPrepared) {
        throw new Error(`No source provided for ${name}. Use --${name} <path|url>, --source-dir <dir>, or --archive <path|url>.`);
      }
      const candidate = explicitPrepared
        ? resolveCandidate({ name, prepared: explicitPrepared, explicit: true })
        : resolveCandidate({ name, prepared: sharedPrepared, explicit: false });
      updates.push(inspectCandidate(name, candidate));
    }

    const lock = readLock(root);
    const current = {};
    for (const name of Object.keys(CONVERTER_DEFS)) {
      const locked = lock && lock.converters && lock.converters[name];
      const local = readSourceEntry(root, name);
      current[name] = {
        version: locked ? String(locked.version) : local.version,
        sha256: locked ? String(locked.sha256 || "") : local.sha256,
      };
    }

    const effective = [];
    for (const update of updates) {
      const currentEntry = current[update.name];
      const from = currentEntry.version;
      const cmp = compareVersions(update.version, from);
      if (cmp < 0 && !allowVersionDecrease) {
        throw new Error(
          `${update.name}: refusing rollback ${from} -> ${update.version}. `
          + "Use the older source explicitly only after a deliberate review, "
          + "or pass --allow-version-decrease when upstream changed its version scheme."
        );
      }
      update.from = from;
      update.sameVersion = cmp === 0;
      update.changed = cmp !== 0 || update.sha256 !== currentEntry.sha256;
      if (update.sameVersion && update.changed && !allowSameVersion) {
        throw new Error(
          `${update.name}: VERSION is still ${update.version}, but the source hash changed. `
          + "Ask upstream to bump VERSION, or pass --allow-same-version after reviewing the diff."
        );
      }
      if (update.changed) effective.push(update);
    }

    const summary = updates.map((u) => (
      `${u.name}: ${u.from} -> ${u.version} (${u.license.family})${u.changed ? "" : " [unchanged]"}`
    ));
    if (!apply) {
      return { applied: false, changed: effective.map((u) => u.name), summary, updates };
    }

    snapshot = snapshotState(root);
    try {
      for (const update of effective) {
        const def = CONVERTER_DEFS[update.name];
        atomicCopy(update.file, path.join(root, def.sourceFile));
      }
      if (effective.length || !lock) {
        const lockUpdates = lock ? effective : updates;
        const updatedLock = buildUpdatedLock({ root, updates: lockUpdates });
        writeLock(root, updatedLock);
      }
      wrote = true;
      if (verify) {
        if (typeof verifyRunner === "function") {
          await verifyRunner({ root, python });
        } else {
          runVerification({ root, python });
        }
      }
    } catch (error) {
      if (snapshot) {
        try {
          restoreState(snapshot);
        } catch (restoreError) {
          const rollbackError = new Error(
            `Converter update failed and rollback also failed: ${restoreError.message}. `
              + `Original error: ${error.message}`,
            { cause: restoreError }
          );
          rollbackError.originalError = error;
          throw rollbackError;
        }
      }
      const phase = wrote ? "verification" : "apply";
      throw new Error(
        `Converter update ${phase} failed; previous sources, lock and platform binaries were restored.\n${error.message}`,
        { cause: error }
      );
    }

    return {
      applied: true,
      verified: verify,
      changed: effective.map((u) => u.name),
      summary,
      updates,
      lockPath: lockPath(root),
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    if (snapshot) fs.rmSync(snapshot.dir, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`Usage:
  npm run converters:update -- --archive <path|url> [--apply] [--verify]
  npm run converters:update -- --abc2xml <path|url> --xml2abc <path|url> [--apply] [--verify]
  npm run converters:update -- --source-dir <dir> [--apply] [--verify]

Default is a dry run. --apply writes the sources and sources.lock.json.
--verify runs build --verify, goldens:check and the converter tests; on failure
it restores the previous sources, lock and platform binaries.
--allow-same-version permits a reviewed source change without a VERSION bump.
--allow-version-decrease permits an explicit upstream version-scheme change
  (for example 268 -> 118); review the source diff first.
Accepted sources: .py files, .zip archives, or directories. URLs must be https://.
`);
    return;
  }
  if (!args.archive && !args["source-dir"] && !args.abc2xml && !args.xml2abc) {
    throw new Error("Nothing to do. Pass --archive, --source-dir, or explicit --abc2xml/--xml2abc.");
  }
  const result = await applyConverterUpdate({
    root: typeof args["repo-root"] === "string" ? path.resolve(args["repo-root"]) : repoRoot,
    archive: typeof args.archive === "string" ? args.archive : undefined,
    sourceDir: typeof args["source-dir"] === "string" ? args["source-dir"] : undefined,
    explicit: {
      abc2xml: typeof args.abc2xml === "string" ? args.abc2xml : undefined,
      xml2abc: typeof args.xml2abc === "string" ? args.xml2abc : undefined,
    },
    apply: Boolean(args.apply),
    allowSameVersion: Boolean(args["allow-same-version"]),
    allowVersionDecrease: Boolean(args["allow-version-decrease"]),
    verify: Boolean(args.verify),
    python: typeof args.python === "string" ? args.python : "",
  });
  for (const line of result.summary) console.log(line);
  if (!result.applied) {
    console.log("Dry run. Re-run with --apply to write the sources and sources.lock.json.");
    return;
  }
  if (!result.changed.length) {
    console.log("Nothing changed.");
    return;
  }
  console.log(`Updated: ${result.changed.join(", ")}`);
  console.log(`Lock: ${result.lockPath}`);
  console.log("Next: npm run converters:build -- --verify && npm run converters:goldens:check");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  });
}
