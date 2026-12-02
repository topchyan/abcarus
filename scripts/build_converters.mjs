#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifyConverters } from "./verify_converters.mjs";
import { verifySourcesAgainstLock } from "./lib/converter_sources.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pinnedPyInstaller = "6.22.3";
const tools = [
  { name: "abc2xml", script: path.join(repoRoot, "third_party", "abc2xml", "abc2xml.py") },
  { name: "xml2abc", script: path.join(repoRoot, "third_party", "xml2abc", "xml2abc.py") },
];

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
  throw new Error(`Unsupported build platform: ${process.platform}-${process.arch}`);
}

function executableName(name) {
  return process.platform === "win32" ? `${name}.exe` : name;
}

function resolvePython(explicit) {
  const candidate = explicit || process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
  if (candidate.includes(path.sep) || candidate.includes("/")) return path.resolve(repoRoot, candidate);
  return candidate;
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function pythonJson(python, code) {
  const output = execFileSync(python, ["-c", code], { encoding: "utf8" }).trim();
  return JSON.parse(output);
}

function installHint(python) {
  return [
    `PyInstaller ${pinnedPyInstaller} is required to build the frozen converters.`,
    `Install it with: ${python} -m pip install pyinstaller==${pinnedPyInstaller}`,
    "Use a virtual environment if you do not want to modify system Python.",
  ].join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const platform = typeof args.platform === "string" ? args.platform : detectPlatform();
  const python = resolvePython(typeof args.python === "string" ? args.python : undefined);
  const outDir = path.resolve(
    typeof args.out === "string" ? args.out : path.join(repoRoot, "third_party", "converters", platform),
  );
  const workRoot = path.join(repoRoot, "kitchen", "tools", "converters-build", platform);

  const { entries } = verifySourcesAgainstLock(repoRoot);

  for (const tool of tools) {
    if (!fs.existsSync(tool.script)) throw new Error(`Missing converter source: ${tool.script}`);
  }

  let environment;
  try {
    environment = pythonJson(
      python,
      "import json, platform, PyInstaller; print(json.dumps({'pyinstaller': PyInstaller.__version__, 'python': platform.python_version()}))",
    );
  } catch (error) {
    throw new Error(`${installHint(python)}\n\n${error && error.message ? error.message : String(error)}`, {
      cause: error,
    });
  }

  if (environment.pyinstaller !== pinnedPyInstaller) {
    throw new Error(
      [
        `PyInstaller ${environment.pyinstaller} is installed, but ABCarus pins ${pinnedPyInstaller}.`,
        installHint(python),
      ].join("\n"),
    );
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(workRoot, { recursive: true });

  const manifest = {
    platform,
    generatedAt: new Date().toISOString(),
    python: environment.python,
    pyinstaller: environment.pyinstaller,
    converters: {},
    sources: Object.fromEntries(
      Object.entries(entries).map(([name, entry]) => [name, { version: entry.version, sha256: entry.sha256 }]),
    ),
  };

  for (const tool of tools) {
    const workDir = path.join(workRoot, tool.name);
    const specDir = path.join(workRoot, "spec");
    fs.rmSync(workDir, { recursive: true, force: true });
    fs.mkdirSync(specDir, { recursive: true });
    const utf8Hook = path.join(specDir, "utf8_stdio.py");
    fs.writeFileSync(
      utf8Hook,
      "import sys\n" +
        "for stream in (sys.stdout, sys.stderr):\n" +
        "    try:\n" +
        "        stream.reconfigure(encoding='utf-8', errors='replace')\n" +
        "    except Exception:\n" +
        "        pass\n",
    );

    console.log(`Building ${tool.name} for ${platform}...`);
    const result = spawnSync(
      python,
      [
        "-m",
        "PyInstaller",
        "--onefile",
        "--noconfirm",
        "--clean",
        "--log-level",
        "WARN",
        "--name",
        tool.name,
        "--distpath",
        outDir,
        "--workpath",
        workDir,
        "--specpath",
        specDir,
        "--runtime-hook",
        utf8Hook,
        tool.script,
      ],
      { cwd: repoRoot, stdio: "inherit" },
    );
    if (result.status !== 0) {
      throw new Error(`PyInstaller failed for ${tool.name} (exit ${result.status}).`);
    }

    const binaryPath = path.join(outDir, executableName(tool.name));
    if (!fs.existsSync(binaryPath)) throw new Error(`PyInstaller did not produce ${binaryPath}`);
    if (process.platform !== "win32") fs.chmodSync(binaryPath, 0o755);

    const versionOutput = execFileSync(binaryPath, ["--version"], { encoding: "utf8" }).trim();
    const versionMatch = versionOutput.match(/\b(\d+(?:\.\d+)*)\b/);
    manifest.converters[tool.name] = {
      version: versionMatch ? versionMatch[1] : versionOutput,
      file: path.basename(binaryPath),
      size: fs.statSync(binaryPath).size,
      sha256: sha256(binaryPath),
    };
  }

  fs.writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  for (const [name, info] of Object.entries(manifest.converters)) {
    console.log(`  ${name}: version ${info.version}, ${(info.size / (1024 * 1024)).toFixed(1)} MiB`);
  }

  if (args.verify) {
    await verifyConverters({ outDir, python });
  }
  console.log(`Frozen converters ready in ${path.relative(repoRoot, outDir)}.`);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
