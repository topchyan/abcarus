#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  getConverterPlatformKey,
  resolveConverterPath,
} = require("../../src/main/conversion/converters");
const { extractMxlXmlText } = require("../../src/main/conversion/mxl");
const { convertAbcToMusicXml } = require("../../src/main/conversion/backends/abc2xml");
const { convertMusicXmlToAbc } = require("../../src/main/conversion/backends/xml2abc");

function u16(value) {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}

function u32(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value >>> 0);
  return buffer;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.data, "utf8");
    const method = entry.method ?? 0;
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(method), u16(0), u16(0),
      u32(0), u32(data.length), u32(data.length), u16(name.length), u16(0),
      name, data,
    ]);
    localParts.push(local);
    centralParts.push(Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(method), u16(0), u16(0),
      u32(0), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(offset), name,
    ]));
    offset += local.length;
  }
  const central = Buffer.concat(centralParts);
  const local = Buffer.concat(localParts);
  const end = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length),
    u32(central.length), u32(local.length), u16(0),
  ]);
  return Buffer.concat([local, central, end]);
}

const containerXml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
  "  <rootfiles>",
  '    <rootfile full-path="musicxml/score.xml" media-type="application/vnd.recordare.musicxml+xml"/>',
  "  </rootfiles>",
  "</container>",
].join("\n");

{
  const zip = buildZip([
    { name: "META-INF/container.xml", data: containerXml },
    { name: "musicxml/score.xml", data: "<score-partwise><part-list/></score-partwise>" },
  ]);
  const result = extractMxlXmlText(zip);
  assert.equal(result.entryName, "musicxml/score.xml");
  assert.match(result.xmlText, /<score-partwise>/);
}

{
  const zip = buildZip([
    { name: "score.xml", data: "<score-partwise>fallback</score-partwise>" },
  ]);
  const result = extractMxlXmlText(zip);
  assert.equal(result.entryName, "score.xml");
  assert.match(result.xmlText, /fallback/);
}

{
  assert.throws(() => extractMxlXmlText(Buffer.from("not a zip")), (error) => error.code === "MXL_EXTRACT_FAILED");
  const unsupported = buildZip([
    { name: "META-INF/container.xml", data: containerXml },
    { name: "musicxml/score.xml", data: "<score/>", method: 99 },
  ]);
  assert.throws(() => extractMxlXmlText(unsupported), (error) => error.code === "MXL_UNSUPPORTED_COMPRESSION");
}

{
  const previous = process.env.ABCARUS_CONVERTERS_DIR;
  const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "abcarus-converter-resolve-"));
  try {
    const platform = getConverterPlatformKey();
    assert.ok(platform, "platform must be known");
    process.env.ABCARUS_CONVERTERS_DIR = temp;
    assert.throws(() => resolveConverterPath("unknown-converter"), (error) => error.code === "CONVERTER_MISSING");
    if (process.platform !== "win32") {
      const name = "abc2xml";
      const filePath = path.join(temp, name);
      await fs.promises.writeFile(filePath, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      assert.equal(resolveConverterPath(name), filePath);
    }
  } finally {
    if (previous === undefined) delete process.env.ABCARUS_CONVERTERS_DIR;
    else process.env.ABCARUS_CONVERTERS_DIR = previous;
    await fs.promises.rm(temp, { recursive: true, force: true });
  }
}

let convertersAvailable = true;
try {
  resolveConverterPath("abc2xml");
  resolveConverterPath("xml2abc");
} catch {
  convertersAvailable = false;
}

if (convertersAvailable) {
  const abcText = [
    "X:1",
    "T:Frozen converter test",
    "M:4/4",
    "L:1/4",
    "K:C",
    "C D E F | G A B c |",
    "",
  ].join("\n");
  const abc2xmlPath = resolveConverterPath("abc2xml");
  const xml2abcPath = resolveConverterPath("xml2abc");
  const exported = await convertAbcToMusicXml({ converterPath: abc2xmlPath, abcText });
  assert.match(exported.xmlText, /<score-partwise/);
  assert.match(exported.xmlText, /Frozen converter test/);

  const temp = await fs.promises.mkdtemp(path.join(os.tmpdir(), "abcarus-converter-roundtrip-"));
  try {
    const xmlPath = path.join(temp, "input.musicxml");
    await fs.promises.writeFile(xmlPath, exported.xmlText, "utf8");
    const imported = await convertMusicXmlToAbc({ converterPath: xml2abcPath, inputPath: xmlPath });
    assert.match(imported.abcText, /^X:1/m);
    assert.match(imported.abcText, /T:Frozen converter test/);

    const mxlPath = path.join(temp, "input.mxl");
    await fs.promises.writeFile(mxlPath, buildZip([
      { name: "META-INF/container.xml", data: containerXml },
      { name: "musicxml/score.xml", data: exported.xmlText },
    ]));
    const mxlImported = await convertMusicXmlToAbc({ converterPath: xml2abcPath, inputPath: mxlPath });
    assert.match(mxlImported.abcText, /T:Frozen converter test/);
  } finally {
    await fs.promises.rm(temp, { recursive: true, force: true });
  }

  console.log("converters harness: all tests passed (frozen binaries exercised)");
} else {
  console.log("converters harness: all tests passed (frozen binaries not built; converter round-trip skipped)");
}
