const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { ConversionError } = require("./utils");

const CONVERTER_NAMES = new Set(["abc2xml", "xml2abc"]);

let cachedManifest;

function getConverterPlatformKey() {
  if (process.platform === "win32") return "win-x64";
  if (process.platform === "darwin") return process.arch === "arm64" ? "darwin-arm64" : "darwin-x64";
  if (process.platform === "linux") return "linux-x64";
  return "";
}

function converterExecutableName(name) {
  return process.platform === "win32" ? `${name}.exe` : name;
}

function repoRootFromHere() {
  // This file lives in `src/main/conversion/`.
  return path.resolve(__dirname, "..", "..", "..");
}

function converterDirs() {
  const dirs = [];
  const override = String(process.env.ABCARUS_CONVERTERS_DIR || "").trim();
  if (override) dirs.push(path.resolve(override));

  const platform = getConverterPlatformKey();
  if (!platform) return dirs;

  // Packaged electron-builder app: large executables live in app.asar.unpacked.
  const unpackedRoot = path.join(
    String(process.resourcesPath || ""),
    "app.asar.unpacked",
    "third_party",
    "converters",
    platform
  );
  if (process.resourcesPath) dirs.push(unpackedRoot);

  // Dev tree and the plain-directory AppImage layout.
  dirs.push(path.join(repoRootFromHere(), "third_party", "converters", platform));
  return [...new Set(dirs)];
}

function isExecutableFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform === "win32") return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findConverterPath(name) {
  if (!CONVERTER_NAMES.has(name)) return null;
  const filename = converterExecutableName(name);
  for (const dir of converterDirs()) {
    const candidate = path.join(dir, filename);
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

function resolveConverterPath(name) {
  if (!CONVERTER_NAMES.has(name)) {
    throw new ConversionError(
      "Converter not found.",
      `Unknown converter: ${String(name || "")}`,
      "CONVERTER_MISSING"
    );
  }
  const converterPath = findConverterPath(name);
  if (converterPath) return converterPath;
  const platform = getConverterPlatformKey() || `${process.platform}-${process.arch}`;
  throw new ConversionError(
    "Converter not found.",
    `Missing ${converterExecutableName(name)} for ${platform}. `
      + "Build it with `npm run converters:build`.",
    "CONVERTER_MISSING"
  );
}

function readConverterManifest() {
  if (cachedManifest !== undefined) return cachedManifest;
  for (const dir of converterDirs()) {
    const manifestPath = path.join(dir, "manifest.json");
    try {
      const raw = fs.readFileSync(manifestPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        cachedManifest = parsed;
        return cachedManifest;
      }
    } catch {
      // Try the next candidate directory.
    }
  }
  cachedManifest = null;
  return cachedManifest;
}

function formatConverterVersions(manifest = readConverterManifest()) {
  if (!manifest || !manifest.converters || typeof manifest.converters !== "object") return "";
  const parts = [];
  for (const name of ["abc2xml", "xml2abc"]) {
    const info = manifest.converters[name];
    const version = info && info.version ? String(info.version).trim() : "";
    if (version) parts.push(`${name} ${version}`);
  }
  return parts.join(", ");
}

function runConverter({
  converterPath,
  args,
  cwd,
  timeoutMs = 20000,
  maxOutputBytes = 10 * 1024 * 1024,
}) {
  return new Promise((resolve, reject) => {
    const child = spawn(converterPath, args || [], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
    });

    let stdoutLen = 0;
    let stderrLen = 0;
    const stdoutChunks = [];
    const stderrChunks = [];
    let finished = false;

    const fail = (err) => {
      if (finished) return;
      finished = true;
      reject(err);
    };

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      fail(
        new ConversionError(
          "Converter timed out.",
          `Timed out after ${timeoutMs}ms.`,
          "CONVERSION_TIMEOUT"
        )
      );
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdoutLen += chunk.length;
      if (stdoutLen > maxOutputBytes) {
        child.kill("SIGKILL");
        fail(
          new ConversionError(
            "Converter output too large.",
            "Stdout exceeded limit.",
            "OUTPUT_TOO_LARGE"
          )
        );
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr.on("data", (chunk) => {
      stderrLen += chunk.length;
      if (stderrLen > maxOutputBytes) {
        child.kill("SIGKILL");
        fail(
          new ConversionError(
            "Converter output too large.",
            "Stderr exceeded limit.",
            "OUTPUT_TOO_LARGE"
          )
        );
        return;
      }
      stderrChunks.push(chunk);
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      fail(
        new ConversionError(
          "Failed to launch converter.",
          err && err.message ? err.message : String(err),
          "SPAWN_FAILED"
        )
      );
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (finished) return;
      finished = true;
      const stdout = Buffer.concat(stdoutChunks).toString("utf8").trim();
      const stderr = Buffer.concat(stderrChunks).toString("utf8").trim();
      if (code !== 0) {
        reject(
          new ConversionError(
            "Converter failed.",
            stderr || stdout || `Exit code ${code}`,
            "CONVERSION_FAILED"
          )
        );
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

module.exports = {
  CONVERTER_NAMES,
  getConverterPlatformKey,
  findConverterPath,
  resolveConverterPath,
  readConverterManifest,
  formatConverterVersions,
  runConverter,
};
