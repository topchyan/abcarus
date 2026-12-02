import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;

function readUInt16LE(buffer, offset) {
  return buffer[offset] | (buffer[offset + 1] << 8);
}

function readUInt32LE(buffer, offset) {
  return (
    buffer[offset]
    | (buffer[offset + 1] << 8)
    | (buffer[offset + 2] << 16)
    | (buffer[offset + 3] << 24)
  ) >>> 0;
}

function findEndOfCentralDirectory(buffer) {
  const minOffset = Math.max(0, buffer.length - 22 - 0xffff);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (readUInt32LE(buffer, offset) === EOCD_SIGNATURE) return offset;
  }
  return -1;
}

export function readZipEntries(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) throw new Error("Not a ZIP archive (EOCD not found).");
  const entryCount = readUInt16LE(buffer, eocd + 10);
  const centralDirOffset = readUInt32LE(buffer, eocd + 16);
  if (entryCount === 0xffff || centralDirOffset === 0xffffffff) {
    throw new Error("ZIP64 archives are not supported by this helper.");
  }
  const entries = [];
  let offset = centralDirOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (offset + 46 > buffer.length || readUInt32LE(buffer, offset) !== CENTRAL_DIR_SIGNATURE) {
      throw new Error("Corrupt ZIP central directory.");
    }
    const method = readUInt16LE(buffer, offset + 10);
    const compressedSize = readUInt32LE(buffer, offset + 20);
    const uncompressedSize = readUInt32LE(buffer, offset + 24);
    const nameLength = readUInt16LE(buffer, offset + 28);
    const extraLength = readUInt16LE(buffer, offset + 30);
    const commentLength = readUInt16LE(buffer, offset + 32);
    const localHeaderOffset = readUInt32LE(buffer, offset + 42);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > buffer.length) throw new Error("Corrupt ZIP entry name.");
    entries.push({
      name: buffer.toString("utf8", nameStart, nameEnd).replace(/\\/g, "/"),
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

export function readZipEntry(buffer, entry) {
  const localOffset = entry.localHeaderOffset;
  if (localOffset + 30 > buffer.length || readUInt32LE(buffer, localOffset) !== LOCAL_HEADER_SIGNATURE) {
    throw new Error(`Corrupt ZIP local header for ${entry.name}.`);
  }
  const nameLength = readUInt16LE(buffer, localOffset + 26);
  const extraLength = readUInt16LE(buffer, localOffset + 28);
  const dataStart = localOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) throw new Error(`Truncated ZIP entry ${entry.name}.`);
  const compressed = buffer.subarray(dataStart, dataEnd);
  if (entry.method === 0) return Buffer.from(compressed);
  if (entry.method === 8) {
    try {
      return zlib.inflateRawSync(compressed);
    } catch (error) {
      throw new Error(
        `Unable to inflate ${entry.name}: ${error && error.message ? error.message : String(error)}`,
        { cause: error }
      );
    }
  }
  throw new Error(`Unsupported ZIP compression method ${entry.method} for ${entry.name}.`);
}

export function safeZipEntryPath(entryName) {
  const normalized = String(entryName || "").replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || normalized.includes("../") || normalized === "..") {
    return "";
  }
  return normalized;
}

export function extractZipToDir(zipPath, destDir) {
  const buffer = fs.readFileSync(zipPath);
  const extracted = [];
  for (const entry of readZipEntries(buffer)) {
    const relative = safeZipEntryPath(entry.name);
    if (!relative) continue;
    const target = path.join(destDir, relative);
    if (entry.name.endsWith("/")) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, readZipEntry(buffer, entry));
    extracted.push(target);
  }
  return extracted;
}
