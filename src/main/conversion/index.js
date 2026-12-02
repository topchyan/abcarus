const fs = require("fs");
const path = require("path");
const { app } = require("electron");
const { ConversionError, parseArgString } = require("./utils");
const { resolveConverterPath, runConverter } = require("./converters");
const {
  convertAbcBatchToMusicXml: runAbcBatchToMusicXml,
  convertAbcToMusicXml: runAbcToMusicXml,
} = require("./backends/abc2xml");
const { convertMusicXmlToAbc } = require("./backends/xml2abc");
const { convertMidiToAbc } = require("./backends/midi2abc");

function resolveMidi2abcPath() {
  const root = resolveThirdPartyRoot();
  const converterPath = path.join(root, "midi2abc", "midi2abc.mjs");
  if (fs.existsSync(converterPath)) return converterPath;
  throw new ConversionError(
    "Converter not found.",
    `Missing midi2abc at ${converterPath}`,
    "CONVERTER_MISSING"
  );
}

function resolveThirdPartyRoot() {
  const devRoot = path.join(app.getAppPath(), "third_party");
  const unpacked = path.join(process.resourcesPath || "", "app.asar.unpacked", "third_party");
  if (app.isPackaged && fs.existsSync(unpacked)) return unpacked;
  if (fs.existsSync(devRoot)) return devRoot;
  return devRoot;
}

async function convertFileToAbc({ kind, inputPath, args }) {
  if (kind === "musicxml" || kind === "mxl") {
    const extraArgs = parseArgString(args);
    const converterPath = resolveConverterPath("xml2abc");
    return convertMusicXmlToAbc({ converterPath, inputPath, extraArgs });
  }
  if (kind === "midi") {
    const midiArgs = parseArgString(args);
    const converterPath = resolveMidi2abcPath();
    return convertMidiToAbc({ inputPath, converterPath, extraArgs: midiArgs });
  }
  throw new ConversionError(
    "Unsupported import format.",
    `Unknown import kind: ${kind}`,
    "UNSUPPORTED_KIND"
  );
}

async function convertAbcToMusicXml({ abcText, args }) {
  const converterPath = resolveConverterPath("abc2xml");
  const extraArgs = parseArgString(args);
  return runAbcToMusicXml({ converterPath, abcText, extraArgs });
}

async function convertAbcBatchToMusicXml({ items, args }) {
  const converterPath = resolveConverterPath("abc2xml");
  const extraArgs = parseArgString(args);
  return runAbcBatchToMusicXml({ converterPath, items, extraArgs });
}

function parseConverterVersion(stdout) {
  const text = String(stdout || "").trim();
  const match = text.match(/\b(\d+(?:\.\d+)*)\b/);
  return match ? match[1] : text;
}

async function probeConverter(name) {
  const converterPath = resolveConverterPath(name);
  const result = await runConverter({
    converterPath,
    args: ["--version"],
    timeoutMs: 10000,
  });
  return {
    ok: true,
    path: converterPath,
    version: parseConverterVersion(result.stdout),
  };
}

async function checkConversionTools() {
  const result = {
    abc2xml: { ok: false, path: null, error: "", detail: "", code: "", version: "" },
    xml2abc: { ok: false, path: null, error: "", detail: "", code: "", version: "" },
    midi2abc: { ok: false, path: null, error: "", detail: "", code: "", version: "" },
  };

  for (const name of ["abc2xml", "xml2abc"]) {
    try {
      result[name] = await probeConverter(name);
    } catch (e) {
      result[name] = {
        ok: false,
        path: null,
        error: e && e.message ? e.message : `${name} not found.`,
        detail: e && e.detail ? e.detail : "",
        code: e && e.code ? e.code : "",
        version: "",
      };
    }
  }

  try {
    const converterPath = resolveMidi2abcPath();
    result.midi2abc = { ok: true, path: converterPath, version: "" };
  } catch (e) {
    result.midi2abc = {
      ok: false,
      path: null,
      error: e && e.message ? e.message : "midi2abc not found.",
      detail: e && e.detail ? e.detail : "",
      code: e && e.code ? e.code : "",
      version: "",
    };
  }

  return result;
}

module.exports = {
  convertFileToAbc,
  convertAbcBatchToMusicXml,
  convertAbcToMusicXml,
  resolveThirdPartyRoot,
  ConversionError,
  checkConversionTools,
};
