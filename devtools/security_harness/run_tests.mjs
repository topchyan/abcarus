#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const { normalizeAllowedExternalUrl } = require("../../src/main/url_security.js");

async function importBundledModule(filePath) {
  const result = await build({
    entryPoints: [resolve(filePath)],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
  });
  const encoded = Buffer.from(result.outputFiles[0].text, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

const {
  callAbc2svgSafely,
  neutralizeUnsafeAbcBlocks,
} = await importBundledModule("src/renderer/security/abc_security.js");
const { createAbc2svgLoader } = await importBundledModule("src/renderer/render/abc2svg_loader.js");

const malicious = [
  "X:1",
  "K:C",
  "%%beginjs",
  "window.api.readFile('/home/user/private.txt')",
  "%%endjs",
  "C D E F|",
  "",
].join("\n");
const neutralized = neutralizeUnsafeAbcBlocks(malicious);
assert.equal(neutralized.length, malicious.length, "security transform must preserve ABC offsets");
assert.equal(neutralized.split("\n").length, malicious.split("\n").length, "security transform must preserve lines");
assert.doesNotMatch(neutralized, /beginjs|readFile|endjs/i);
assert.match(neutralized, /^X:1$/m);
assert.match(neutralized, /^C D E F\|$/m);

const unterminated = "X:1\r\n%%beginjs\r\nthrow new Error('owned')\r\n";
const neutralizedUnterminated = neutralizeUnsafeAbcBlocks(unterminated);
assert.equal(neutralizedUnterminated.length, unterminated.length);
assert.doesNotMatch(neutralizedUnterminated, /throw|beginjs/i);

const informationFieldBlock = [
  "X:1",
  "I:beginjs",
  "window.api.writeFile('/home/user/owned.txt', 'owned')",
  "I:endjs",
  "K:C",
].join("\n");
const neutralizedInformationFieldBlock = neutralizeUnsafeAbcBlocks(informationFieldBlock);
assert.equal(neutralizedInformationFieldBlock.length, informationFieldBlock.length);
assert.doesNotMatch(neutralizedInformationFieldBlock, /beginjs|writeFile|endjs/i);
assert.match(neutralizedInformationFieldBlock, /^K:C$/m);

const loadJsDirectives = [
  "X:1",
  "K:C",
  "%%loadjs https://example.invalid/extension.js",
  "I:loadjs ../../extension.js",
  "C D E F|",
].join("\n");
const neutralizedLoadJs = neutralizeUnsafeAbcBlocks(loadJsDirectives);
assert.equal(neutralizedLoadJs.length, loadJsDirectives.length);
assert.equal(neutralizedLoadJs.split("\n").length, loadJsDirectives.split("\n").length);
assert.doesNotMatch(neutralizedLoadJs, /loadjs|extension\.js/i);
assert.match(neutralizedLoadJs, /^C D E F\|$/m);

let moduleLoaderInput = "";
const abc2svgLoader = createAbc2svgLoader({
  windowRef: {
    abc2svg: {
      modules: {
        load(content) {
          moduleLoaderInput = content;
          return true;
        },
      },
    },
  },
});
assert.equal(abc2svgLoader.ensureAbc2svgModules(loadJsDirectives), true);
assert.doesNotMatch(moduleLoaderInput, /loadjs|extension\.js/i);
assert.equal(await abc2svgLoader.ensureAbc2svgModulesAsync(loadJsDirectives), true);
assert.doesNotMatch(moduleLoaderInput, /loadjs|extension\.js/i);

const rawMarkup = [
  "X:1",
  "%%beginml",
  "<img src=x onerror=\"window.api.readFile('/home/user/private.txt')\">",
  "%%endml",
  "K:C",
].join("\n");
const neutralizedRawMarkup = neutralizeUnsafeAbcBlocks(rawMarkup);
assert.equal(neutralizedRawMarkup.length, rawMarkup.length);
assert.doesNotMatch(neutralizedRawMarkup, /beginml|onerror|endml/i);
assert.match(neutralizedRawMarkup, /^K:C$/m);

const supportedSvg = "%%beginsvg\n<defs>\n<path id=\"glyph\" d=\"M0 0\"/>\n</defs>\n%%endsvg";
assert.equal(neutralizeUnsafeAbcBlocks(supportedSvg), supportedSvg, "custom SVG definitions must remain supported");

let received = "";
callAbc2svgSafely({
  tosvg(_name, text) { received = text; },
}, "test", malicious);
assert.equal(received, neutralized);

assert.equal(normalizeAllowedExternalUrl("https://example.com/help"), "https://example.com/help");
assert.equal(normalizeAllowedExternalUrl("http://example.com/"), "http://example.com/");
for (const blocked of [
  "file:///home/user/private.txt",
  "javascript:alert(1)",
  "data:text/html,owned",
  "mailto:private@example.com",
  "https://user:password@example.com/private",
  "abcarus-sf2://local/token.sf2",
  "not a url",
]) {
  assert.equal(normalizeAllowedExternalUrl(blocked), "", `must reject ${blocked}`);
}

const rendererFiles = [
  "src/renderer/app/navigation/measure_navigation_controller.js",
  "src/renderer/playback/drum_preview_controller.js",
  "src/renderer/playback/playback_prepare_controller.js",
  "src/renderer/render/abc_to_svg_markup.js",
  "src/renderer/render/render_pipeline_controller.js",
  "src/renderer/tools/import_export/import_export_feature.js",
];
for (const file of rendererFiles) {
  const source = await readFile(file, "utf8");
  assert.doesNotMatch(source, /\.tosvg\s*\(/, `${file} must use callAbc2svgSafely()`);
}

const mainSource = await readFile("src/main/index.js", "utf8");
assert.match(mainSource, /webContents\.on\("will-navigate"/);
assert.match(mainSource, /webContents\.setWindowOpenHandler/);
assert.match(mainSource, /normalizeAllowedExternalUrl\(targetUrl\)/);

const ipcSource = await readFile("src/main/ipc.js", "utf8");
assert.match(ipcSource, /ipcMain\.handle\("shell:open-external"/);
assert.match(ipcSource, /const target = normalizeAllowedExternalUrl\(url\)/);

// P0: the renderer must not own filesystem access. Path traversal is stopped in
// main by the path guard, and preload is sandbox-compatible (no Node built-ins).
const preloadSource = await readFile("src/preload.js", "utf8");
assert.doesNotMatch(preloadSource, /require\("fs"\)/, "preload must not require fs");
assert.doesNotMatch(preloadSource, /require\("path"\)/, "preload must not require path");
assert.doesNotMatch(preloadSource, /require\("url"\)/, "preload must not require url");
assert.doesNotMatch(preloadSource, /readFileBase64/, "preload must not expose raw file reads");

assert.match(mainSource, /sandbox:\s*true/, "main window must be sandboxed");
assert.match(mainSource, /createPathGuard\(/, "main must create the path guard");
assert.match(mainSource, /await primePathGuard\(\)/, "main must prime guard roots from settings");

for (const channel of [
  "file:read",
  "file:write",
  "file:rename",
  "file:exists",
  "file:mkdirp",
  "library:parse-file",
  "templates:open-file",
  "chordpro:pdf",
  "set-list-sync:publish",
]) {
  const handlerStart = ipcSource.indexOf(`ipcMain.handle("${channel}"`);
  assert.ok(handlerStart >= 0, `${channel} handler is missing`);
  const nextHandler = ipcSource.indexOf('ipcMain.handle("', handlerStart + 1);
  const handlerSlice = ipcSource.slice(
    handlerStart,
    nextHandler === -1 ? undefined : nextHandler,
  );
  const guardIndex = handlerSlice.indexOf("guardedPath(");
  assert.ok(guardIndex >= 0, `${channel} must validate the path`);
  const firstFsIndex = handlerSlice.indexOf("fs.promises.");
  const firstShellIndex = handlerSlice.indexOf("shell.openPath(");
  const firstIoIndex = firstFsIndex === -1
    ? firstShellIndex
    : firstShellIndex === -1
      ? firstFsIndex
      : Math.min(firstFsIndex, firstShellIndex);
  if (firstIoIndex !== -1) {
    assert.ok(
      guardIndex < firstIoIndex,
      `${channel} must validate the path before touching the filesystem`,
    );
  }
}
assert.match(ipcSource, /^\s{2,}pathGuard,\s*$/m, "ipc must receive the path guard");

// Renderer-supplied paths stay guarded even when a main-side store does the write.
// The Set List sync store writes its target with plain fs (mkdir + rename), so the
// IPC handler must run the guard itself.
assert.match(
  ipcSource,
  /set-list-sync:publish[\s\S]{0,700}guardedPath\(requestedPath\)/,
  "set-list-sync:publish must validate the renderer-supplied file path",
);
assert.match(
  ipcSource,
  /set-list-sync:list[\s\S]{0,900}grantSync\(entryPath\)/,
  "set-list-sync:list must grant synced Set List files so they can be opened",
);
assert.match(
  ipcSource,
  /templates:pick-folder[\s\S]{0,1800}pathGuard\.addRoot\(selected\)/,
  "choosing a Templates folder must grant it immediately",
);

// Scanning is a read of an already-trusted folder: it must not add the renderer's
// root to the allowlist (that would let a compromised renderer grant itself "/").
assert.doesNotMatch(
  ipcSource,
  /library:scan[\s\S]{0,600}addRoot\(/,
  "library:scan must not widen the file allowlist",
);
assert.match(
  ipcSource,
  /library:scan[\s\S]{0,600}guardedPath\(rootDir\)/,
  "library:scan must validate the folder it scans",
);
assert.match(
  ipcSource,
  /library:scan-discover[\s\S]{0,600}guardedPath\(rootDir\)/,
  "library:scan-discover must validate the folder it scans",
);
assert.match(
  ipcSource,
  /mobile-library:share[\s\S]{0,600}guardedPath\(rootDir\)/,
  "mobile-library:share must validate the root it shares",
);

// Recent entries are granted again at startup, so they must never be recorded for
// a path the renderer was not already allowed to touch.
assert.match(
  ipcSource,
  /async function rememberRecentPath[\s\S]{0,500}guardedPath\(raw\)/,
  "recent entries must be validated before they are granted",
);
for (const channel of ["recent:add", "recent:file", "recent:folder"]) {
  const start = ipcSource.indexOf(`ipcMain.handle("${channel}"`);
  assert.ok(start >= 0, `${channel} handler is missing`);
  const slice = ipcSource.slice(start, start + 900);
  assert.ok(slice.includes("rememberRecentPath("), `${channel} must validate before recording`);
}
assert.doesNotMatch(
  ipcSource,
  /recent:folder[\s\S]{0,700}addRootSync/,
  "recent:folder must not widen the allowlist",
);
assert.match(
  ipcSource,
  /recent:folder[\s\S]{0,900}rememberRecentPath\(root,\s*\{\s*directory:\s*true\s*\}\)/,
  "recent:folder must grant directory semantics, not the parent directory",
);

// Changing a path-bearing setting must refresh the guard, otherwise the new folder
// only works after a restart (EACCES_GUARDED until then).
assert.match(
  mainSource,
  /refreshPathGuardForSettings\(patch\)/,
  "updateSettings must refresh file access grants",
);
for (const key of ["templatesFolder", "mobileSetListFolder", "soundfontPaths"]) {
  assert.ok(
    mainSource.includes(`PATH_GRANTING_SETTINGS`) && mainSource.includes(`"${key}"`),
    `path-granting setting ${key} must trigger a guard refresh`,
  );
}


const rendererHtml = await readFile("src/renderer/index.html", "utf8");
assert.match(rendererHtml, /script-src\s+'self'/);
assert.doesNotMatch(rendererHtml, /unsafe-eval/);

const abc2svgRuntime = await readFile("third_party/abc2svg/abc2svg-1.js", "utf8");
assert.doesNotMatch(abc2svgRuntime, /eval\(meter\.top/);
assert.match(abc2svgRuntime, /meter\.top\.split\(\/\[ \+\]\+\//);

const debugDumpSource = await readFile("src/renderer/app/diagnostics/debug_dump_builder.js", "utf8");
assert.match(debugDumpSource, /privacyNotice:/);

const releaseWorkflow = await readFile(".github/workflows/release-assets.yml", "utf8");
assert.match(releaseWorkflow, /^permissions:\n {2}contents: read$/m);
assert.match(releaseWorkflow, /^ {2}publish-release:[\s\S]*?^ {4}permissions:\n {6}contents: write$/m);

console.log("security harness: all tests passed");
