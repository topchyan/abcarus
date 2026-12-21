#!/usr/bin/env node
// Prepare a reproducible "dist" archive from an abc2svg tip source build and
// rewrite config/abc2svg-runtime.json + patch recipes to pin it.
//
// Upstream publishes built dist only in release archives. When a fix lands in
// tip before the next release, this script repacks the tip build into the
// release layout so runtime:apply stays the single application path.
//
// Why: upstream publishes only *release* archives (built dist). A tip build has
// no archive, so we repack the built dist into the same layout the release
// archive uses, pin its SHA256, and keep the normal runtime:apply path working.
//
// Usage (from repo root):
//   node scripts/abc2svg_tip_pin.mjs \
//     --built third_party/_upd/.cand/abc2svg-tip \
//     --source-zip third_party/_upd/abc2svg-tip-20261201-015026Z.zip \
//     --out third_party/_upd/abc2svg-tip-dist-20261130.zip \
//     [--root-name abc2svg-v1.23.7-tip-20261130] [--write] [--dry-run]
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDir = path.join(root, "third_party", "abc2svg");
const lockPath = path.join(runtimeDir, "runtime-files.json");
const manifestPath = path.join(root, "config", "abc2svg-runtime.json");

function arg(name, fallback = "") {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const builtDir = path.resolve(arg("built"));
const sourceZip = path.resolve(arg("source-zip"));
const outZip = path.resolve(arg("out"));
const rootName = arg("root-name", "abc2svg-v1.23.7-tip-20261130");
const write = process.argv.includes("--write");

if (!arg("built") || !arg("source-zip") || !arg("out")) {
  console.error("Usage: node scripts/abc2svg_tip_pin.mjs --built <dir> --source-zip <zip> --out <zip> [--root-name n] [--write]");
  process.exit(2);
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const writeJson = (p, value) => fs.writeFileSync(p, `${JSON.stringify(value, null, 2)}\n`);

const lock = readJson(lockPath);
const manifest = readJson(manifestPath);
const names = Object.keys(lock.files).sort();

// 1) Upstream (unpatched) content map: built tip first, then the vendored file.
const upstream = new Map();
const fromBuild = [];
const fromTree = [];
for (const name of names) {
  const built = path.join(builtDir, name);
  if (fs.existsSync(built)) {
    upstream.set(name, fs.readFileSync(built));
    fromBuild.push(name);
  } else {
    const vendored = path.join(runtimeDir, name);
    if (!fs.existsSync(vendored)) {
      console.error(`Missing managed file in both build and tree: ${name}`);
      process.exit(1);
    }
    upstream.set(name, fs.readFileSync(vendored));
    fromTree.push(name);
  }
}

// 2) Patch queue: drop patches whose exact target disappeared upstream.
const keptPatches = [];
const droppedPatches = [];
const finalMap = new Map(upstream);
for (const ref of manifest.patches) {
  const recipePath = path.join(root, ref.recipe);
  const recipe = readJson(recipePath);
  const base = finalMap.get(recipe.target);
  if (!base) {
    console.error(`Patch target not managed: ${recipe.id} -> ${recipe.target}`);
    process.exit(1);
  }
  const text = base.toString("utf8");
  const occurrences = text.split(recipe.replacement.from).length - 1;
  if (occurrences === 0) {
    droppedPatches.push({ id: recipe.id, reason: "target no longer present upstream (fixed upstream)" });
    continue;
  }
  if (occurrences !== 1) {
    console.error(`${recipe.id}: expected 1 target, found ${occurrences}`);
    process.exit(1);
  }
  const output = Buffer.from(text.replace(recipe.replacement.from, recipe.replacement.to));
  recipe.expectedInputSha256 = sha256(base);
  recipe.expectedOutputSha256 = sha256(output);
  finalMap.set(recipe.target, output);
  keptPatches.push({ ref, recipe, recipePath, occurrences });
}

// 3) Stage the dist archive in the release layout.
const stageRoot = path.join(root, "third_party", "_upd", ".stage", rootName);
fs.rmSync(path.join(root, "third_party", "_upd", ".stage"), { recursive: true, force: true });
for (const [name, buf] of upstream) {
  const dest = path.join(stageRoot, name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
}
// Normalize timestamps so the archive hash is reproducible from the same
// inputs (zip stores per-file mtime; staged files otherwise carry "now").
const fixedSeconds = Math.floor(Date.parse("2026-11-30T00:00:00Z") / 1000);
const setTimes = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) setTimes(abs);
    fs.utimesSync(abs, fixedSeconds, fixedSeconds);
  }
};
setTimes(stageRoot);
fs.rmSync(outZip, { force: true });
// Sorted explicit file list (no directory walking) keeps entry order stable.
const nameList = [...upstream.keys()]
  .sort()
  .map((name) => `${rootName}/${name}`)
  .join("\n");
execFileSync("zip", ["-q", "-X", "-@", outZip], {
  cwd: path.join(root, "third_party", "_upd", ".stage"),
  input: `${nameList}\n`,
  env: { ...process.env, TZ: "UTC" },
});
const archiveSha = sha256(fs.readFileSync(outZip));

// 4) New manifest: same managed set, new hashes/patch queue.
const nextManifest = JSON.parse(JSON.stringify(manifest));
nextManifest.upstream.date = arg("vdate", "2026-11-30");
nextManifest.upstream.version = arg("version", nextManifest.upstream.version);
nextManifest.upstream.archiveUrl = path.relative(root, outZip);
nextManifest.upstream.archiveSha256 = archiveSha;
nextManifest.upstream.distribution = "tip-build";
nextManifest.upstream.sourceZipUrl = manifest.upstream.sourceZipUrl
  || "https://chiselapp.com/user/moinejf/repository/abc2svg/zip/abc2svg-tip.zip?uuid=tip";
nextManifest.upstream.sourceZipSha256 = sha256(fs.readFileSync(sourceZip));
nextManifest.upstream.sourceVdate = arg("vdate", "2026-11-30");

for (const [fileName, metadata] of Object.entries(nextManifest.artifacts)) {
  const up = upstream.get(fileName);
  const fin = finalMap.get(fileName);
  if (!up || !fin) {
    console.error(`Artifact not managed: ${fileName}`);
    process.exit(1);
  }
  metadata.upstreamSha256 = sha256(up);
  metadata.sha256 = sha256(fin);
}
nextManifest.patches = keptPatches.map(({ ref }) => ref);

const lockFiles = {};
for (const name of [...finalMap.keys()].sort()) lockFiles[name] = sha256(finalMap.get(name));
const lockText = `${JSON.stringify({ schema: "abcarus.abc2svg-runtime-files.v1", files: lockFiles }, null, 2)}\n`;
nextManifest.filesLockSha256 = sha256(lockText);

// 5) Report / write.
console.log(`managed files: ${names.length} (built: ${fromBuild.length}, from tree: ${fromTree.length})`);
console.log(`archive: ${path.relative(root, outZip)}`);
console.log(`archive sha256: ${archiveSha}`);
console.log(`artifacts:`);
for (const [name, meta] of Object.entries(nextManifest.artifacts)) {
  console.log(`  ${name}\n    upstream ${meta.upstreamSha256}\n    final    ${meta.sha256}`);
}
console.log(`patches kept: ${keptPatches.map((p) => p.recipe.id).join(", ") || "(none)"}`);
for (const p of keptPatches) {
  console.log(`  ${p.recipe.id}: input ${p.recipe.expectedInputSha256.slice(0, 12)} -> output ${p.recipe.expectedOutputSha256.slice(0, 12)}`);
}
for (const d of droppedPatches) console.log(`  DROPPED ${d.id}: ${d.reason}`);
console.log(`files lock sha256: ${nextManifest.filesLockSha256}`);

if (write) {
  for (const p of keptPatches) writeJson(p.recipePath, p.recipe);
  writeJson(manifestPath, nextManifest);
  console.log("wrote config/abc2svg-runtime.json and patch recipes");
  console.log("now run: npm run abc2svg:runtime:apply -- --archive " + path.relative(root, outZip));
  console.log("(runtime-files.json is regenerated by runtime:apply)");
} else {
  console.log("dry run: pass --write to update config and patch recipes");
}
