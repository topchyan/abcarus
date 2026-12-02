#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifySourcesAgainstLock } from "./lib/converter_sources.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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

function detectPlatform() {
  if (process.platform === "win32") return "win-x64";
  if (process.platform === "darwin") return process.arch === "arm64" ? "darwin-arm64" : "darwin-x64";
  if (process.platform === "linux") return "linux-x64";
  throw new Error(`Unsupported platform: ${process.platform}-${process.arch}`);
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const platform = typeof args.platform === "string" ? args.platform : detectPlatform();
  const outDir = path.resolve(
    typeof args.out === "string"
      ? args.out
      : path.join(repoRoot, "third_party", "converters", platform)
  );
  const manifestPath = path.join(outDir, "manifest.json");
  const hint = `Build them first: npm run converters:build -- --platform ${platform}`;

  verifySourcesAgainstLock(repoRoot);

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing frozen converter manifest: ${manifestPath}\n${hint}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.platform !== platform) {
    throw new Error(`Converter manifest is for ${manifest.platform}, expected ${platform}.\n${hint}`);
  }

  for (const name of ["abc2xml", "xml2abc"]) {
    const info = manifest.converters && manifest.converters[name];
    if (!info || !info.file) throw new Error(`Manifest does not describe ${name}.\n${hint}`);
    const binaryPath = path.join(outDir, info.file);
    if (!fs.existsSync(binaryPath)) throw new Error(`Missing converter binary: ${binaryPath}\n${hint}`);
    if (process.platform !== "win32") fs.accessSync(binaryPath, fs.constants.X_OK);
    const actualHash = sha256(binaryPath);
    if (info.sha256 && actualHash !== info.sha256) {
      throw new Error(
        `Hash mismatch for ${binaryPath}.\n  manifest: ${info.sha256}\n  actual:   ${actualHash}\n${hint}`
      );
    }
    const output = execFileSync(binaryPath, ["--version"], { encoding: "utf8" }).trim();
    if (info.version && !output.includes(info.version)) {
      throw new Error(`Version probe for ${binaryPath} returned "${output}", expected ${info.version}.`);
    }
  }

  console.log(`Frozen converters OK for ${platform}: ${path.relative(repoRoot, outDir)}`);
}

try {
  main();
} catch (error) {
  console.error(error && error.message ? error.message : String(error));
  process.exit(1);
}
