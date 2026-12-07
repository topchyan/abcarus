#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CONVERTER_FIXTURES, writeFixtures } from "./lib/converter_fixtures.mjs";
import { readSourceEntry } from "./lib/converter_sources.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const abc2xmlScript = path.join(repoRoot, "third_party", "abc2xml", "abc2xml.py");
const xml2abcScript = path.join(repoRoot, "third_party", "xml2abc", "xml2abc.py");
const goldenRoot = path.join(repoRoot, "devtools", "converters_harness", "golden");
const actualRoot = path.join(repoRoot, "kitchen", "tools", "converter-goldens", "actual");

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

function resolvePython(explicit) {
  const candidate = explicit || process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
  return candidate.includes("/") || candidate.includes(path.sep)
    ? path.resolve(repoRoot, candidate)
    : candidate;
}

const PYTHON_UTF8_ENV = {
  ...process.env,
  PYTHONUTF8: "1",
  PYTHONIOENCODING: "utf-8",
  PYTHONLEGACYWINDOWSSTDIO: "0",
};

function run(command, args, { cwd, timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    execFile(command, args, { cwd, env: PYTHON_UTF8_ENV, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({
        code: error ? Number(error.code) || 1 : 0,
        stdout: Buffer.from(stdout || ""),
        stderr: Buffer.from(stderr || ""),
      });
    });
  });
}

function normalizeGolden(buffer) {
  return Buffer.from(
    buffer
      .toString("utf8")
      .replace(/\r\n/g, "\n")
      .replace(/<encoding-date>[^<]*<\/encoding-date>/g, "<encoding-date>1970-01-01</encoding-date>"),
    "utf8",
  );
}

function firstDifference(expected, actual) {
  const expectedText = expected.toString("utf8").split(/\r?\n/);
  const actualText = actual.toString("utf8").split(/\r?\n/);
  const count = Math.max(expectedText.length, actualText.length);
  for (let i = 0; i < count; i += 1) {
    if (expectedText[i] === actualText[i]) continue;
    return `line ${i + 1}: expected ${JSON.stringify((expectedText[i] || "").slice(0, 160))}, `
      + `actual ${JSON.stringify((actualText[i] || "").slice(0, 160))}`;
  }
  return "byte-level difference (line endings or encoding)";
}

function writeActual(relativePath, buffer) {
  const target = path.join(actualRoot, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer);
  return target;
}

function goldenPath(kind, fixtureName, extension) {
  return path.join(goldenRoot, kind, `${fixtureName.replace(/\.abc$/, "")}${extension}`);
}

function generate({ python }) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "abcarus-converter-goldens-"));
  try {
    const fixturesDir = path.join(tempDir, "fixtures");
    writeFixtures(fixturesDir);
    fs.mkdirSync(path.join(goldenRoot, "abc2xml"), { recursive: true });
    fs.mkdirSync(path.join(goldenRoot, "xml2abc"), { recursive: true });
    for (const fixture of CONVERTER_FIXTURES) {
      const inputPath = path.join(fixturesDir, fixture.name);
      const xmlResult = execFileSync(python, [abc2xmlScript, ...(fixture.abc2xmlArgs || []), inputPath], {
        cwd: fixturesDir,
        env: PYTHON_UTF8_ENV,
        maxBuffer: 64 * 1024 * 1024,
      });
      const xmlPath = goldenPath("abc2xml", fixture.name, ".xml");
      fs.writeFileSync(xmlPath, normalizeGolden(xmlResult));
      const abcResult = execFileSync(python, [xml2abcScript, xmlPath], {
        cwd: path.dirname(xmlPath),
        env: PYTHON_UTF8_ENV,
        maxBuffer: 64 * 1024 * 1024,
      });
      fs.writeFileSync(goldenPath("xml2abc", fixture.name, ".abc"), normalizeGolden(abcResult));
      console.log(`updated ${path.relative(repoRoot, xmlPath)} and xml2abc/${fixture.name.replace(/\.abc$/, "")}.abc`);
    }
    const abc2xml = readSourceEntry(repoRoot, "abc2xml");
    const xml2abc = readSourceEntry(repoRoot, "xml2abc");
    const manifest = {
      generatedAt: new Date().toISOString(),
      sources: {
        abc2xml: { version: abc2xml.version, sha256: abc2xml.sha256 },
        xml2abc: { version: xml2abc.version, sha256: xml2abc.sha256 },
      },
      fixtures: CONVERTER_FIXTURES.map((fixture) => fixture.name),
    };
    fs.writeFileSync(path.join(goldenRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`goldens updated (${CONVERTER_FIXTURES.length} fixtures)`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function check({ python }) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "abcarus-converter-goldens-"));
  const failures = [];
  try {
    const fixturesDir = path.join(tempDir, "fixtures");
    writeFixtures(fixturesDir);
    for (const fixture of CONVERTER_FIXTURES) {
      const xmlGoldenPath = goldenPath("abc2xml", fixture.name, ".xml");
      const abcGoldenPath = goldenPath("xml2abc", fixture.name, ".abc");
      if (!fs.existsSync(xmlGoldenPath) || !fs.existsSync(abcGoldenPath)) {
        throw new Error(`Missing goldens for ${fixture.name}. Run: npm run converters:goldens:update`);
      }
      const inputPath = path.join(fixturesDir, fixture.name);
      const xmlActual = await run(python, [abc2xmlScript, ...(fixture.abc2xmlArgs || []), inputPath], { cwd: fixturesDir });
      const xmlExpected = fs.readFileSync(xmlGoldenPath);
      if (xmlActual.code !== 0 || Buffer.compare(normalizeGolden(xmlExpected), normalizeGolden(xmlActual.stdout)) !== 0) {
        failures.push({
          label: `abc2xml/${fixture.name}`,
          expected: xmlExpected,
          actual: xmlActual.stdout,
          actualPath: writeActual(`abc2xml/${fixture.name.replace(/\.abc$/, "")}.xml`, xmlActual.stdout),
        });
      }

      const abcActual = await run(python, [xml2abcScript, xmlGoldenPath], { cwd: path.dirname(xmlGoldenPath) });
      const abcExpected = fs.readFileSync(abcGoldenPath);
      if (abcActual.code !== 0 || Buffer.compare(normalizeGolden(abcExpected), normalizeGolden(abcActual.stdout)) !== 0) {
        failures.push({
          label: `xml2abc/${fixture.name}`,
          expected: abcExpected,
          actual: abcActual.stdout,
          actualPath: writeActual(`xml2abc/${fixture.name.replace(/\.abc$/, "")}.abc`, abcActual.stdout),
        });
      }
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  if (failures.length) {
    console.error("Converter golden check FAILED:");
    for (const failure of failures) {
      console.error(`- ${failure.label}: ${firstDifference(failure.expected, failure.actual)}`);
      console.error(`  actual output: ${path.relative(repoRoot, failure.actualPath)}`);
    }
    console.error("Review the diff. If the new behavior is intentional, run: npm run converters:goldens:update");
    process.exit(1);
  }
  console.log(`Converter golden check: OK (${CONVERTER_FIXTURES.length} fixtures)`);
}

const args = parseArgs(process.argv.slice(2));
const python = resolvePython(typeof args.python === "string" ? args.python : undefined);
if (args.update) generate({ python });
else await check({ python });
