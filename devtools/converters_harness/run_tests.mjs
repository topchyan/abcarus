#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { applyConverterUpdate } from "../../scripts/apply_converter_update.mjs";
import { verifySourcesAgainstLock } from "../../scripts/lib/converter_sources.mjs";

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
  assert.match(result.xmlBuffer.toString("utf8"), /<score-partwise>/);
}

{
  const zip = buildZip([
    { name: "score.xml", data: "<score-partwise>fallback</score-partwise>" },
  ]);
  const result = extractMxlXmlText(zip);
  assert.equal(result.entryName, "score.xml");
  assert.match(result.xmlBuffer.toString("utf8"), /fallback/);
}

{
  const utf16Xml = Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from('<?xml version="1.0" encoding="UTF-16"?><score-partwise><work><work-title>Արամ</work-title></work></score-partwise>', "utf16le"),
  ]);
  const zip = buildZip([
    { name: "META-INF/container.xml", data: containerXml },
    { name: "musicxml/score.xml", data: utf16Xml },
  ]);
  const result = extractMxlXmlText(zip);
  assert.ok(result.xmlBuffer.equals(utf16Xml), "UTF-16 MusicXML bytes and BOM must be preserved");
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


async function testUpdatePipeline() {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "abcarus-update-pipeline-"));
  try {
    for (const name of ["abc2xml", "xml2abc"]) {
      await fs.promises.mkdir(path.join(root, "third_party", name), { recursive: true });
      await fs.promises.copyFile(
        path.resolve(`third_party/${name}/${name}.py`),
        path.join(root, "third_party", name, `${name}.py`)
      );
    }
    await fs.promises.mkdir(path.join(root, "third_party", "converters"), { recursive: true });
    await fs.promises.copyFile(
      path.resolve("third_party/converters/sources.lock.json"),
      path.join(root, "third_party", "converters", "sources.lock.json")
    );

    const candidates = path.join(root, "candidates");
    await fs.promises.mkdir(candidates, { recursive: true });
    const abcSource = await fs.promises.readFile(path.resolve("third_party/abc2xml/abc2xml.py"), "latin1");
    const xmlSource = await fs.promises.readFile(path.resolve("third_party/xml2abc/xml2abc.py"), "latin1");
    const abcVersion = Number(abcSource.match(/^VERSION = (\d+)$/m)[1]);
    const xmlVersion = Number(xmlSource.match(/^VERSION = (\d+)$/m)[1]);
    const abcNext = abcVersion + 1;
    const abcNext2 = abcVersion + 2;
    const abcNext3 = abcVersion + 3;
    const xmlNext = xmlVersion + 1;
    const xmlNext2 = xmlVersion + 2;
    const xmlNext3 = xmlVersion + 3;
    await fs.promises.writeFile(path.join(candidates, "abc2xml.py"), abcSource.replace(/VERSION = \d+/, `VERSION = ${abcNext}`));
    await fs.promises.writeFile(path.join(candidates, "xml2abc.py"), xmlSource.replace(/VERSION = \d+/, `VERSION = ${xmlNext}`));

    const targetAbc = path.join(root, "third_party", "abc2xml", "abc2xml.py");
    const before = await fs.promises.readFile(targetAbc);
    const dryRun = await applyConverterUpdate({ root, sourceDir: candidates, apply: false });
    assert.equal(dryRun.applied, false);
    assert.deepEqual(dryRun.changed, ["abc2xml", "xml2abc"]);
    assert.deepEqual(await fs.promises.readFile(targetAbc), before, "dry run must not modify sources");

    const applied = await applyConverterUpdate({ root, sourceDir: candidates, apply: true });
    assert.equal(applied.applied, true);
    const lockAfter = JSON.parse(await fs.promises.readFile(path.join(root, "third_party", "converters", "sources.lock.json"), "utf8"));
    assert.equal(lockAfter.converters.abc2xml.version, String(abcNext));
    assert.equal(lockAfter.converters.xml2abc.version, String(xmlNext));
    assert.match(await fs.promises.readFile(targetAbc, "latin1"), new RegExp(`VERSION = ${abcNext}`));

    const platformKey = process.platform === "win32"
      ? "win-x64"
      : process.platform === "darwin"
        ? (process.arch === "arm64" ? "darwin-arm64" : "darwin-x64")
        : "linux-x64";
    const platformDir = path.join(root, "third_party", "converters", platformKey);
    await fs.promises.mkdir(platformDir, { recursive: true });
    await fs.promises.writeFile(path.join(platformDir, "old.bin"), "old");

    const archivePath = path.join(root, "candidates.zip");
    await fs.promises.writeFile(archivePath, buildZip([
      { name: "pkg/abc2xml.py", data: abcSource.replace(/VERSION = \d+/, `VERSION = ${abcNext2}`) },
      { name: "pkg/xml2abc.py", data: xmlSource.replace(/VERSION = \d+/, `VERSION = ${xmlNext2}`) },
    ]));
    const archiveDryRun = await applyConverterUpdate({ root, archive: archivePath, apply: false });
    assert.deepEqual(archiveDryRun.changed, ["abc2xml", "xml2abc"]);

    let failedVerify = null;
    try {
      await applyConverterUpdate({
        root,
        archive: archivePath,
        apply: true,
        verify: true,
        verifyRunner: async ({ root: checkRoot }) => {
          await fs.promises.writeFile(path.join(checkRoot, "third_party", "converters", platformKey, "new.bin"), "new");
          throw new Error("simulated build failure");
        },
      });
      assert.fail("verification failure must reject");
    } catch (error) {
      failedVerify = error;
    }
    assert.match(failedVerify.message, /verification failed/);
    assert.match(failedVerify.message, /restored/);
    const lockAfterRollback = JSON.parse(await fs.promises.readFile(path.join(root, "third_party", "converters", "sources.lock.json"), "utf8"));
    assert.equal(lockAfterRollback.converters.abc2xml.version, String(abcNext));
    assert.match(await fs.promises.readFile(targetAbc, "latin1"), new RegExp(`VERSION = ${abcNext}`));
    assert.equal(await fs.promises.readFile(path.join(platformDir, "old.bin"), "utf8"), "old");
    await assert.rejects(() => fs.promises.access(path.join(platformDir, "new.bin")), /ENOENT/);

    const verifiedApply = await applyConverterUpdate({
      root,
      archive: archivePath,
      apply: true,
      verify: true,
      verifyRunner: async () => {},
    });
    assert.equal(verifiedApply.verified, true);
    const lockAfterVerify = JSON.parse(await fs.promises.readFile(path.join(root, "third_party", "converters", "sources.lock.json"), "utf8"));
    assert.equal(lockAfterVerify.converters.abc2xml.version, String(abcNext2));
    assert.equal(lockAfterVerify.converters.xml2abc.version, String(xmlNext2));

    const sameVersionCandidates = path.join(root, "same-version-candidates");
    await fs.promises.mkdir(sameVersionCandidates, { recursive: true });
    await fs.promises.writeFile(
      path.join(sameVersionCandidates, "abc2xml.py"),
      abcSource.replace(/VERSION = \d+/, `VERSION = ${abcNext2}`) + "\n# same-version source change\n"
    );
    await fs.promises.writeFile(
      path.join(sameVersionCandidates, "xml2abc.py"),
      xmlSource.replace(/VERSION = \d+/, `VERSION = ${xmlNext2}`) + "\n# same-version source change\n"
    );
    await assert.rejects(
      () => applyConverterUpdate({ root, sourceDir: sameVersionCandidates, apply: false }),
      new RegExp(`VERSION is still ${abcNext2}`)
    );
    const sameVersionApplied = await applyConverterUpdate({
      root,
      sourceDir: sameVersionCandidates,
      apply: true,
      allowSameVersion: true,
    });
    assert.deepEqual(sameVersionApplied.changed, ["abc2xml", "xml2abc"]);

    verifySourcesAgainstLock(root);
    const driftedAbc = path.join(root, "third_party", "abc2xml", "abc2xml.py");
    await fs.promises.appendFile(driftedAbc, "\n# unrecorded drift\n");
    assert.throws(() => verifySourcesAgainstLock(root), /does not match/);

    const gplCandidates = path.join(root, "gpl-candidates");
    await fs.promises.mkdir(gplCandidates, { recursive: true });
    await fs.promises.writeFile(
      path.join(gplCandidates, "abc2xml.py"),
      abcSource.replace(/VERSION = \d+/, `VERSION = ${abcNext3}`).replaceAll("Lesser GNU General Public License", "GNU General Public License")
    );
    await fs.promises.writeFile(path.join(gplCandidates, "xml2abc.py"), xmlSource.replace(/VERSION = \d+/, `VERSION = ${xmlNext3}`));
    await assert.rejects(
      () => applyConverterUpdate({ root, sourceDir: gplCandidates, apply: false }),
      /unsupported license \(GPL\)/
    );

    const rollbackCandidates = path.join(root, "rollback-candidates");
    await fs.promises.mkdir(rollbackCandidates, { recursive: true });
    await fs.promises.writeFile(path.join(rollbackCandidates, "abc2xml.py"), abcSource.replace(/VERSION = \d+/, "VERSION = 1"));
    await fs.promises.writeFile(path.join(rollbackCandidates, "xml2abc.py"), xmlSource.replace(/VERSION = \d+/, "VERSION = 1"));
    await assert.rejects(
      () => applyConverterUpdate({ root, sourceDir: rollbackCandidates, apply: false }),
      /refusing rollback/
    );
    const allowedDecrease = await applyConverterUpdate({
      root,
      sourceDir: rollbackCandidates,
      apply: false,
      allowVersionDecrease: true,
    });
    assert.deepEqual(allowedDecrease.changed, ["abc2xml", "xml2abc"]);
  } finally {
    await fs.promises.rm(root, { recursive: true, force: true });
  }
}

await testUpdatePipeline();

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
