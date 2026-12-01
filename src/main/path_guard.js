// Path guard for renderer-driven file access.
//
// The renderer is untrusted: a crafted .abc file can lead to DOM injection, and
// the renderer can call file:read / file:write / file:rename / file:mkdirp over
// IPC. This module keeps those calls inside an allowlist of roots the user has
// actually exposed to the app (userData, temp, app bundle, library roots,
// settings-chosen folders, dialog selections, CLI/recent files).
//
// Lexical containment alone is not enough (symlinks, ".."), so the final target
// is also resolved through realpath when it exists.

const PATH_SEPARATOR_RE = /[\\/]+$/;

function createPathGuard({ fs, path, platform = process.platform } = {}) {
  if (!fs || !path) throw new Error("createPathGuard requires fs and path");

  const caseFold = platform === "win32" || platform === "darwin";
  const roots = new Map();
  const files = new Map();
  const directories = new Map();

  function fold(value) {
    const raw = String(value || "");
    return caseFold ? raw.toLowerCase() : raw;
  }

  function resolve(target) {
    return path.resolve(String(target || ""));
  }

  function remember(store, absolutePath) {
    const key = fold(absolutePath);
    store.set(key, absolutePath);
    return key;
  }

  function isWithin(child, parent) {
    const childKey = fold(child);
    const parentKey = fold(parent);
    if (childKey === parentKey) return true;
    const relative = path.relative(parentKey, childKey);
    return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
  }

  function isAllowedLexically(absolutePath) {
    const key = fold(absolutePath);
    if (files.has(key)) return true;
    for (const root of roots.values()) {
      if (isWithin(absolutePath, root)) return true;
    }
    for (const directory of directories.values()) {
      if (isWithin(absolutePath, directory)) return true;
    }
    return false;
  }

  function addRootSync(dirPath) {
    const raw = String(dirPath || "").trim();
    if (!raw || !path.isAbsolute(raw)) return "";
    return remember(roots, resolve(raw));
  }

  function grantSync(target, { directory = false } = {}) {
    const raw = String(target || "").trim();
    if (!raw || !path.isAbsolute(raw)) return "";
    const absolute = resolve(raw);
    if (directory) return remember(directories, absolute);
    remember(files, absolute);
    return remember(directories, path.dirname(absolute));
  }

  async function realPathOrNull(target) {
    try {
      return await fs.promises.realpath(target);
    } catch {
      return null;
    }
  }

  async function addRoot(dirPath) {
    const key = addRootSync(dirPath);
    const real = await realPathOrNull(String(dirPath || ""));
    if (real) remember(roots, real);
    return key;
  }

  async function grant(target, options = {}) {
    const key = grantSync(target, options);
    const real = await realPathOrNull(String(target || ""));
    if (real) {
      if (options.directory) remember(directories, real);
      else remember(directories, path.dirname(real));
    }
    return key;
  }

  async function resolveForCheck(absolutePath) {
    const direct = await realPathOrNull(absolutePath);
    if (direct) return direct;
    // Target may not exist yet (mkdirp/save-as). Validate its parent instead.
    const parent = path.dirname(absolutePath);
    if (parent === absolutePath) return absolutePath;
    const realParent = await realPathOrNull(parent);
    return realParent ? path.join(realParent, path.basename(absolutePath)) : absolutePath;
  }

  async function check(target) {
    const raw = String(target || "").trim();
    if (!raw) return { ok: false, code: "EPATH", error: "Missing file path." };
    if (raw.includes("\0")) return { ok: false, code: "EPATH", error: "Invalid file path." };
    const absolute = resolve(raw);
    if (!path.isAbsolute(absolute)) {
      return { ok: false, code: "EPATH", error: "File path must be absolute." };
    }
    if (!isAllowedLexically(absolute)) {
      return {
        ok: false,
        code: "EACCES_GUARDED",
        error: `Access denied: ${path.basename(absolute)} is outside the folders ABCarus may use.`,
      };
    }
    // Symlink escape: the real target must still be inside an allowed root.
    const real = await resolveForCheck(absolute);
    if (real !== absolute && !isAllowedLexically(real)) {
      return {
        ok: false,
        code: "EACCES_GUARDED",
        error: `Access denied: ${path.basename(absolute)} resolves outside the folders ABCarus may use.`,
      };
    }
    return { ok: true, path: absolute };
  }

  return {
    addRoot,
    addRootSync,
    grant,
    grantSync,
    check,
    // Diagnostics for dev/test: never expose to the renderer.
    snapshot: () => ({
      roots: [...roots.values()],
      files: [...files.values()],
      directories: [...directories.values()],
    }),
  };
}

module.exports = { createPathGuard, PATH_SEPARATOR_RE };
