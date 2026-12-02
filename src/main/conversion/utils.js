const fs = require("fs");
const os = require("os");
const path = require("path");

class ConversionError extends Error {
  constructor(message, detail, code) {
    super(message);
    this.code = code;
    this.detail = detail || "";
  }
}

async function withTempDir(fn) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "abcarus-"));
  try {
    return await fn(dir);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

async function findFirstFileByExt(dir, exts) {
  const candidates = exts.map((ext) => ext.toLowerCase());
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (candidates.includes(ext)) return path.join(dir, entry.name);
  }
  return null;
}

function parseArgString(value) {
  if (!value) return [];
  const text = String(value);
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|[^\s]+/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[0]);
  }
  return tokens;
}

module.exports = {
  ConversionError,
  withTempDir,
  findFirstFileByExt,
  parseArgString,
};
