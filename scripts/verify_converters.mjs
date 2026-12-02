#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i] || "");
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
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

function platformKey() {
  if (process.platform === "win32") return "win-x64";
  if (process.platform === "darwin") return process.arch === "arm64" ? "darwin-arm64" : "darwin-x64";
  if (process.platform === "linux") return "linux-x64";
  throw new Error(`Unsupported platform: ${process.platform}-${process.arch}`);
}

function executableName(name) {
  return process.platform === "win32" ? `${name}.exe` : name;
}

function run(command, args, { cwd, timeoutMs = 120000 } = {}) {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { cwd, timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({
          code: error ? Number(error.code) || 1 : 0,
          error,
          stdout: Buffer.from(stdout || ""),
          stderr: Buffer.from(stderr || ""),
        });
      }
    );
  });
}

function describe(mismatch) {
  return [
    mismatch.label,
    `  expected: ${mismatch.expected}`,
    `  actual:   ${mismatch.actual}`,
  ].join("\n");
}

function assertSameBytes(label, expected, actual, failures) {
  if (Buffer.compare(expected, actual) === 0) return;
  failures.push({
    label,
    expected: `${expected.length} bytes`,
    actual: `${actual.length} bytes`,
  });
}

async function compareCommand({ label, pythonCommand, pythonArgs, binaryCommand, binaryArgs, cwd, failures }) {
  const expected = await run(pythonCommand, pythonArgs, { cwd });
  const actual = await run(binaryCommand, binaryArgs, { cwd });
  if (expected.code !== actual.code) {
    failures.push({
      label: `${label}: exit code`,
      expected: String(expected.code),
      actual: String(actual.code),
    });
  }
  assertSameBytes(`${label}: stdout`, expected.stdout, actual.stdout, failures);
  return { expected, actual };
}

const FIXTURES = [
  {
    name: "basic.abc",
    content: [
      "X:1",
      "T:Equivalence Test — Արամ",
      "C:Test Composer",
      "M:4/4",
      "L:1/4",
      "K:Dm",
      "|: D E F G | A B c d | e f g a | d4 :|",
      "",
    ].join("\n"),
  },
  {
    name: "microtones.abc",
    content: [
      "X:1",
      "T:Microtones",
      "M:4/4",
      "L:1/4",
      "K:D",
      "^/2c _/2d =c ^c |",
      "",
    ].join("\n"),
  },
  {
    name: "crlf.abc",
    content: [
      "X:1",
      "T:CRLF Tune",
      "M:3/4",
      "L:1/8",
      "K:G",
      "GAB cde | fga gfe |",
      "",
    ].join("\r\n"),
  },
  {
    name: "multitune.abc",
    content: [
      "X:1",
      "T:First",
      "M:4/4",
      "L:1/4",
      "K:C",
      "C D E F | G A B c |",
      "",
      "X:2",
      "T:Second",
      "M:6/8",
      "L:1/8",
      "K:F",
      "FGA Bcd | cBA GFE |",
      "",
    ].join("\n"),
  },
];

function writeFixtures(root) {
  fs.mkdirSync(root, { recursive: true });
  for (const fixture of FIXTURES) {
    fs.writeFileSync(path.join(root, fixture.name), fixture.content);
  }
}

async function verifyConverters({ outDir, python, quiet = false } = {}) {
  const platform = platformKey();
  const convertersDir = path.resolve(
    outDir || path.join(repoRoot, "third_party", "converters", platform)
  );
  const abc2xmlBinary = path.join(convertersDir, executableName("abc2xml"));
  const xml2abcBinary = path.join(convertersDir, executableName("xml2abc"));
  const abc2xmlScript = path.join(repoRoot, "third_party", "abc2xml", "abc2xml.py");
  const xml2abcScript = path.join(repoRoot, "third_party", "xml2abc", "xml2abc.py");
  const pythonCandidate = python || process.env.PYTHON || "python3";
  const pythonCommand = pythonCandidate.includes("/") || pythonCandidate.includes(path.sep)
    ? path.resolve(repoRoot, pythonCandidate)
    : pythonCandidate;

  for (const filePath of [abc2xmlBinary, xml2abcBinary, abc2xmlScript, xml2abcScript]) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required converter artifact: ${filePath}`);
    }
  }

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "abcarus-converter-equivalence-"));
  const failures = [];
  try {
    const fixturesDir = path.join(tmpDir, "fixtures");
    writeFixtures(fixturesDir);
    const xmlDir = path.join(tmpDir, "xml");
    await fs.promises.mkdir(xmlDir, { recursive: true });

    for (const fixture of FIXTURES) {
      const inputPath = path.join(fixturesDir, fixture.name);
      const args = fixture.name === "microtones.abc" ? ["--mus53", inputPath] : [inputPath];
      const xmlResult = await compareCommand({
        label: `abc2xml ${fixture.name}`,
        pythonCommand,
        pythonArgs: [abc2xmlScript, ...args],
        binaryCommand: abc2xmlBinary,
        binaryArgs: args,
        cwd: fixturesDir,
        failures,
      });
      if (xmlResult.expected.code !== 0 || !xmlResult.expected.stdout.length) {
        failures.push({
          label: `abc2xml ${fixture.name}: reference output`,
          expected: "nonzero exit and non-empty XML",
          actual: `exit ${xmlResult.expected.code}, ${xmlResult.expected.stdout.length} bytes`,
        });
        continue;
      }

      const xmlPath = path.join(xmlDir, `${fixture.name}.xml`);
      await fs.promises.writeFile(xmlPath, xmlResult.expected.stdout);
      await compareCommand({
        label: `xml2abc ${fixture.name}`,
        pythonCommand,
        pythonArgs: [xml2abcScript, xmlPath],
        binaryCommand: xml2abcBinary,
        binaryArgs: [xmlPath],
        cwd: xmlDir,
        failures,
      });
    }

    const batchDir = path.join(tmpDir, "batch");
    const batchInputs = [];
    for (const fixture of FIXTURES.slice(0, 3)) {
      const inputPath = path.join(batchDir, fixture.name);
      await fs.promises.mkdir(batchDir, { recursive: true });
      await fs.promises.writeFile(inputPath, fixture.content);
      batchInputs.push(inputPath);
    }
    const pyOut = path.join(tmpDir, "batch-py");
    const binOut = path.join(tmpDir, "batch-bin");
    await fs.promises.mkdir(pyOut, { recursive: true });
    await fs.promises.mkdir(binOut, { recursive: true });
    const pyBatch = await run(pythonCommand, [abc2xmlScript, "-o", pyOut, ...batchInputs], { cwd: batchDir });
    const binBatch = await run(abc2xmlBinary, ["-o", binOut, ...batchInputs], { cwd: batchDir });
    if (pyBatch.code !== 0 || binBatch.code !== 0) {
      failures.push({
        label: "abc2xml batch: exit codes",
        expected: String(pyBatch.code),
        actual: String(binBatch.code),
      });
    } else {
      const pyFiles = (await fs.promises.readdir(pyOut)).sort();
      const binFiles = (await fs.promises.readdir(binOut)).sort();
      if (JSON.stringify(pyFiles) !== JSON.stringify(binFiles)) {
        failures.push({
          label: "abc2xml batch: output file list",
          expected: pyFiles.join(", "),
          actual: binFiles.join(", "),
        });
      } else {
        for (const name of pyFiles) {
          const expected = await fs.promises.readFile(path.join(pyOut, name));
          const actual = await fs.promises.readFile(path.join(binOut, name));
          assertSameBytes(`abc2xml batch: ${name}`, expected, actual, failures);
        }
      }
    }
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }

  if (failures.length) {
    const details = failures.map(describe).join("\n");
    throw new Error(`Frozen converters differ from the Python scripts:\n${details}`);
  }

  if (!quiet) {
    console.log(
      `Converter equivalence: OK (${FIXTURES.length} fixtures, batch export, ABC->MusicXML->ABC)`
    );
  }
  return { platform, convertersDir, fixtureCount: FIXTURES.length };
}

export { verifyConverters };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  verifyConverters({
    outDir: typeof args.out === "string" ? args.out : undefined,
    python: typeof args.python === "string" ? args.python : undefined,
    quiet: false,
  }).catch((error) => {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  });
}
