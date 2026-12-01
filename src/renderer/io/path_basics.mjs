// Minimal, dependency-free path helpers for the renderer.
//
// The renderer used to call Node's `path` through the preload bridge, which
// required `sandbox: false`. These implementations are intentionally small and
// accept both POSIX and Windows separators so the renderer can do its own path
// arithmetic without Node access.

function lastSeparatorIndex(value) {
  return Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
}

function separatorFor(values) {
  for (const value of values) {
    if (value.includes("\\") && !value.includes("/")) return "\\";
  }
  return "/";
}

export function basename(inputPath) {
  const value = String(inputPath == null ? "" : inputPath).replace(/[\\/]+$/g, "");
  if (!value) return "";
  const index = lastSeparatorIndex(value);
  return index >= 0 ? value.slice(index + 1) : value;
}

export function dirname(inputPath) {
  const value = String(inputPath == null ? "" : inputPath).replace(/[\\/]+$/g, "");
  if (!value) return ".";
  const index = lastSeparatorIndex(value);
  if (index < 0) return ".";
  if (index === 0) return value.slice(0, 1);
  const head = value.slice(0, index);
  if (/^[A-Za-z]:$/.test(head)) return `${head}${separatorFor([value])}`;
  return head;
}

export function join(...parts) {
  const list = parts
    .map((part) => String(part == null ? "" : part))
    .filter((part) => part.length > 0);
  if (!list.length) return ".";
  const separator = separatorFor(list);
  let result = list[0].replace(/[\\/]+$/g, "");
  for (let index = 1; index < list.length; index += 1) {
    let part = list[index].replace(/^[\\/]+/g, "").replace(/[\\/]+$/g, "");
    // A later absolute part is appended by name, not by drive: the bridge used
    // to rely on Node's join, which keeps the first absolute segment.
    part = part.replace(/^[A-Za-z]:[\\/]+/g, "");
    if (!part) continue;
    result = result ? `${result}${separator}${part}` : `${separator}${part}`;
  }
  return result || separator;
}
