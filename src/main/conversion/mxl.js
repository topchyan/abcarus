const { inflateRawSync } = require("zlib");
const { ConversionError } = require("./utils");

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
  if (buffer.length < 22) return -1;
  const minOffset = Math.max(0, buffer.length - 22 - 0xffff);
  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (readUInt32LE(buffer, offset) === EOCD_SIGNATURE) return offset;
  }
  return -1;
}

function readZipEntries(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) {
    throw new ConversionError(
      "Unable to extract .mxl file.",
      "The file is not a ZIP archive (missing end-of-central-directory record).",
      "MXL_EXTRACT_FAILED"
    );
  }

  const entryCount = readUInt16LE(buffer, eocd + 10);
  const centralDirOffset = readUInt32LE(buffer, eocd + 16);
  if (entryCount === 0xffff || centralDirOffset === 0xffffffff) {
    throw new ConversionError(
      "Unable to extract .mxl file.",
      "ZIP64 archives are not supported.",
      "MXL_UNSUPPORTED_ZIP64"
    );
  }

  const entries = [];
  let offset = centralDirOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (offset + 46 > buffer.length || readUInt32LE(buffer, offset) !== CENTRAL_DIR_SIGNATURE) {
      throw new ConversionError(
        "Unable to extract .mxl file.",
        "Corrupt ZIP central directory.",
        "MXL_EXTRACT_FAILED"
      );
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
    if (nameEnd > buffer.length) {
      throw new ConversionError(
        "Unable to extract .mxl file.",
        "Corrupt ZIP entry name.",
        "MXL_EXTRACT_FAILED"
      );
    }
    const name = buffer.toString("utf8", nameStart, nameEnd).replace(/\\/g, "/");
    entries.push({
      name,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset = nameEnd + extraLength + commentLength;
  }
  return entries;
}

function readZipEntry(buffer, entry) {
  const localOffset = entry.localHeaderOffset;
  if (
    localOffset + 30 > buffer.length
    || readUInt32LE(buffer, localOffset) !== LOCAL_HEADER_SIGNATURE
  ) {
    throw new ConversionError(
      "Unable to extract .mxl file.",
      `Corrupt ZIP local header for ${entry.name}.`,
      "MXL_EXTRACT_FAILED"
    );
  }
  const nameLength = readUInt16LE(buffer, localOffset + 26);
  const extraLength = readUInt16LE(buffer, localOffset + 28);
  const dataStart = localOffset + 30 + nameLength + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buffer.length) {
    throw new ConversionError(
      "Unable to extract .mxl file.",
      `Truncated ZIP entry ${entry.name}.`,
      "MXL_EXTRACT_FAILED"
    );
  }
  const compressed = buffer.subarray(dataStart, dataEnd);
  if (entry.method === 0) return Buffer.from(compressed);
  if (entry.method === 8) {
    try {
      return inflateRawSync(compressed);
    } catch (error) {
      throw new ConversionError(
        "Unable to extract .mxl file.",
        `Unable to inflate ${entry.name}: ${error && error.message ? error.message : String(error)}`,
        "MXL_EXTRACT_FAILED"
      );
    }
  }
  throw new ConversionError(
    "Unable to extract .mxl file.",
    `Unsupported ZIP compression method ${entry.method} for ${entry.name}.`,
    "MXL_UNSUPPORTED_COMPRESSION"
  );
}

function decodeXmlEntities(value) {
  return String(value || "")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function findRootfilePath(containerXml) {
  const text = String(containerXml || "");
  const quoted = text.match(
    /<(?:\w+:)?rootfile\b[^>]*\bfull-path\s*=\s*"([^"]+)"/i
  ) || text.match(
    /<(?:\w+:)?rootfile\b[^>]*\bfull-path\s*=\s*'([^']+)'/i
  );
  return quoted ? decodeXmlEntities(quoted[1]).replace(/\\/g, "/") : "";
}

function extractMxlXmlText(buffer) {
  const entries = readZipEntries(buffer);
  const byName = new Map(entries.map((entry) => [entry.name.toLowerCase(), entry]));

  let target = null;
  const container = byName.get("meta-inf/container.xml");
  if (container) {
    const containerXml = readZipEntry(buffer, container).toString("utf8");
    const rootfilePath = findRootfilePath(containerXml);
    if (rootfilePath) target = byName.get(rootfilePath.toLowerCase()) || null;
  }

  if (!target) {
    const xmlEntries = entries.filter((entry) => (
      entry.name.toLowerCase().endsWith(".xml")
      && !entry.name.toLowerCase().startsWith("meta-inf/")
    ));
    target = xmlEntries[0] || null;
  }

  if (!target) {
    throw new ConversionError(
      "Unable to extract .mxl file.",
      "No MusicXML file found inside the archive.",
      "MXL_EXTRACT_FAILED"
    );
  }

  const xmlBuffer = readZipEntry(buffer, target);
  return { xmlText: xmlBuffer.toString("utf8"), entryName: target.name };
}

module.exports = {
  extractMxlXmlText,
};
