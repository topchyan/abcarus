import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import fs from "node:fs";
import { build } from "esbuild";
import Ajv2020 from "ajv/dist/2020.js";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  FAVORITES_CONTRACT_VERSION,
  favoriteTuneKey: canonicalFavoriteTuneKey,
  mergeFavoriteDocuments,
} = require("../../src/shared/favorites-contract/index.cjs");

if (!globalThis.crypto) globalThis.crypto = webcrypto;

async function importBundledModule(filePath) {
  const result = await build({ entryPoints: [filePath], bundle: true, format: "esm", platform: "node", write: false });
  const encoded = Buffer.from(result.outputFiles[0].text, "utf8").toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

const {
  SET_LIST_RESOLUTION,
  SET_LIST_SCHEMA,
  convertLegacySetListState,
  favoriteTuneKey: rendererFavoriteTuneKey,
  hashSetListAbc,
  insertSetListDocumentItem,
  mergeSetListDocuments,
  moveSetListDocumentItems,
  normalizeSetListDocument,
  resolveSetListItem,
  removeSetListDocumentItem,
  serializeSetListDocument,
} = await importBundledModule("src/renderer/tools/set_list/set_list_document.js");

const {
  createEmptySetListDocument,
  createSetListSession,
  normalizeRecentPaths,
} = await importBundledModule("src/renderer/tools/set_list/set_list_session.js");

const {
  createSetListFeature,
} = await importBundledModule("src/renderer/tools/set_list/set_list_feature.js");

const {
  formatSetListUpdatedAt,
  getDropInsertionIndex,
  getMoveTargetIndex,
  getSetListItemContextActions,
  getSetListDragKind,
} = await importBundledModule("src/renderer/tools/set_list/set_list_controller.js");

test("Set List item context menu contains only clear item-scoped actions", () => {
  const actions = getSetListItemContextActions({ hasNote: true, index: 1, itemCount: 3 });
  const commands = actions.filter((entry) => !entry.separator);
  assert.deepEqual(commands.map((entry) => entry.label), [
    "Edit Practice Note…",
    "Set Performance Transposition…",
    "Preview Stored Copy",
    "Update Stored Copy from Library",
    "Duplicate in Set List",
    "Move Earlier",
    "Move Later",
    "Remove from Set List",
  ]);
  assert.equal(commands.some((entry) => entry.action === "refresh"), false);
  assert.equal(commands.some((entry) => entry.action === "copyTuneList"), false);
  assert.equal(commands.find((entry) => entry.action === "remove").destructive, true);
});

await test("Set List last-updated timestamp uses the persisted portable revision", async () => {
  const timestamps = [
    "2026-08-20T12:00:00.000Z",
    "2026-08-20T12:05:00.000Z",
    "2026-08-20T12:10:00.000Z",
  ];
  const session = createSetListSession({
    makeId: () => "set-list-id",
    nowIso: () => timestamps.shift() || "2026-08-20T12:10:00.000Z",
    writeFile: async () => ({ ok: true }),
  });
  assert.equal(session.getState().persistedUpdatedAt, "");
  assert.equal((await session.save("/sets/concert.abcarus-setlist.json")).ok, true);
  assert.equal(session.getState().persistedUpdatedAt, "2026-08-20T12:05:00.000Z");
  session.mutate((document) => { document.title = "Changed locally"; }, { reason: "title" });
  assert.equal(session.getState().persistedUpdatedAt, "2026-08-20T12:05:00.000Z");
  assert.ok(formatSetListUpdatedAt(session.getState().persistedUpdatedAt));
  assert.equal(formatSetListUpdatedAt("not-a-date"), "");
});

const {
  buildSetListCoverMarkup,
  buildSetListExportAbc,
  buildSetListIncipitAbc,
  buildSetListIndexMarkup,
  buildSetListTitlePageMarkup,
  formatSetListIndexTempo,
  formatSetListPrintUpdatedAt,
  composeSetListRenderHeader,
  getPrintableSetListItems,
  namespaceSetListSvgIds,
  numberSetListTuneTitle,
  shouldInjectNewPageBeforeTune,
} = await importBundledModule("src/renderer/print/set_list_markup.js");

const {
  createSetListRendererAdapter,
} = await importBundledModule("src/renderer/tools/set_list/set_list_renderer_adapter.js");

const {
  buildSetListPerformanceView,
  clampSetListTransposeSemitones,
  mergeSetListSnapshotAfterSourceSave,
} = await importBundledModule("src/renderer/tools/set_list/set_list_performance_model.js");

function readFixture(name) {
  return JSON.parse(fs.readFileSync(`devtools/set_list_harness/fixtures/${name}`, "utf8"));
}

function readFavoritesContractFixture() {
  return JSON.parse(fs.readFileSync("src/shared/favorites-contract/fixtures/v1.json", "utf8"));
}

function materializeFavoritesDocument(definition, catalog) {
  return {
    schema: SET_LIST_SCHEMA,
    id: "favorites",
    title: "Favorites",
    kind: "favorites",
    createdAt: "2026-09-01T10:00:00.000Z",
    updatedAt: definition.updatedAt,
    print: {
      headerText: "",
      pageBreaks: "perTune",
      compact: false,
      titlePage: false,
      tuneIndex: "none",
      numberTunes: false,
      indexQrCodes: false,
    },
    items: definition.itemIds.map((id) => structuredClone(catalog[id])),
    favoriteMemberships: structuredClone(definition.memberships),
  };
}

function favoriteMergeSemantics(document) {
  const states = {};
  for (const membership of [...document.favoriteMemberships].sort((a, b) => a.itemId.localeCompare(b.itemId))) {
    states[membership.itemId] = membership.present;
  }
  return {
    activeItemIds: document.items.map((item) => item.id).sort(),
    states,
  };
}

function test(name, fn) {
  const result = fn();
  if (result && typeof result.then === "function") {
    return result.then(() => console.log(`% PASS ${name}`));
  }
  console.log(`% PASS ${name}`);
  return result;
}

await test("print bounds preserve abc2svg systems and honor the skip marker", async () => {
  const mainSource = fs.readFileSync("src/main/index.js", "utf8").replace(/\r\n/g, "\n");
  assert.match(mainSource, /\.print-tune:last-child\s*\{/);
  assert.doesNotMatch(mainSource, /\.print-tune:last-of-type\s*\{/);
  const buildPrintHtmlSource = mainSource.match(
    /function buildPrintHtml\(svgMarkup, fontBase64, suggestedName\) \{[\s\S]*?\n\}(?=\n\nasync function withPrintWindow)/,
  );
  assert.ok(buildPrintHtmlSource, "buildPrintHtml source must be available to the focused print test");

  const context = {
    normalizeSvgFontUrlsForPrint: (value) => value,
    injectFontIntoSvg: (value) => value,
    sanitizePrintFileBaseName: () => "Print",
    escapeHtmlText: (value) => value,
    printPageBodyPadding: () => "24px",
  };
  vm.runInNewContext(`${buildPrintHtmlSource[0]}\nthis.buildPrintHtml = buildPrintHtml;`, context);

  const normalHtml = context.buildPrintHtml("<svg></svg>", "", "Print");
  const diagnosticHtml = context.buildPrintHtml(
    "<!--abcarus:no-normalize-svg-bounds-->\n<svg></svg>",
    "",
    "Print",
  );
  async function runSvgBoundsNormalization(html, { className = "", hasIncipit = false } = {}) {
    const script = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(script, "print HTML must include its preparation script");
    let boundsReads = 0;
    const attributes = new Map([
      ["class", className],
      ["width", "10"],
      ["height", "10"],
    ]);
    const svg = {
      getBBox: () => {
        boundsReads += 1;
        return { x: -4, y: -20, width: 20, height: 50 };
      },
      viewBox: { baseVal: { x: 0, y: 0, width: 10, height: 10 } },
      getAttribute: (name) => attributes.get(name) || "",
      setAttribute: (name, value) => attributes.set(name, value),
    };
    const printContext = {
      document: {
        fonts: null,
        querySelectorAll: (selector) => {
          if (selector === ".set-list-index-incipit svg") return hasIncipit ? [svg] : [];
          return selector === "svg" ? [svg] : [];
        },
      },
      window: {},
    };
    vm.runInNewContext(script[1], printContext);
    await printContext.window._rasterReadyPromise;
    return { attributes, boundsReads };
  }
  const generic = await runSvgBoundsNormalization(normalHtml);
  assert.equal(generic.boundsReads, 1);
  assert.equal(generic.attributes.get("height"), "56px");

  const scoreSystem = await runSvgBoundsNormalization(normalHtml, { className: "f4 tune0" });
  assert.equal(scoreSystem.boundsReads, 0);
  assert.equal(scoreSystem.attributes.get("height"), "10");

  const skipped = await runSvgBoundsNormalization(diagnosticHtml);
  assert.equal(skipped.boundsReads, 0);
  const skippedIncipit = await runSvgBoundsNormalization(diagnosticHtml, { hasIncipit: true });
  assert.equal(skippedIncipit.boundsReads, 1);

});

test("moves removes and inserts immutably", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };
  const source = [a, b, c];
  assert.deepEqual(moveSetListDocumentItems(source, 0, 2).map((item) => item.id), ["b", "c", "a"]);
  assert.equal(moveSetListDocumentItems(source, 4, 0), source);
  assert.deepEqual(removeSetListDocumentItem(source, 1).map((item) => item.id), ["a", "c"]);
  assert.equal(removeSetListDocumentItem(source, -1), source);
  assert.deepEqual(insertSetListDocumentItem(source, { id: "x" }, 1).map((item) => item.id), ["a", "x", "b", "c"]);
  assert.deepEqual(insertSetListDocumentItem(source, { id: "x" }, 99).map((item) => item.id), ["a", "b", "c", "x"]);
  assert.equal(insertSetListDocumentItem(source, null, 0), source);
});

test("maps Set List drops to stable before and after positions", () => {
  const row = {
    dataset: { index: "2" },
    getBoundingClientRect: () => ({ top: 100, height: 40 }),
  };
  assert.deepEqual(getDropInsertionIndex(row, 110, 5), { index: 2, edge: "before" });
  assert.deepEqual(getDropInsertionIndex(row, 130, 5), { index: 3, edge: "after" });
  assert.deepEqual(getDropInsertionIndex(null, 0, 5), { index: 5, edge: "end" });
  assert.equal(getMoveTargetIndex(0, 3, 5), 2);
  assert.equal(getMoveTargetIndex(4, 1, 5), 1);
  assert.equal(getMoveTargetIndex(2, 3, 5), 2);
});

test("Library tune drops override stale internal Set List drag state", () => {
  const eventWithTypes = (...types) => ({ dataTransfer: { types } });
  assert.equal(getSetListDragKind(eventWithTypes("application/x-abcarus-tune-id"), 3), "library-tune");
  assert.equal(getSetListDragKind(eventWithTypes("application/x-abcarus-set-list-item"), null), "set-list-item");
  assert.equal(getSetListDragKind(eventWithTypes("text/plain"), 3), "set-list-item");
  assert.equal(getSetListDragKind(eventWithTypes("text/plain"), null), "");
});

test("accepts lightweight and self-contained portable documents", () => {
  const lightweight = normalizeSetListDocument(readFixture("lightweight.abcarus-setlist.json"));
  const contained = normalizeSetListDocument(readFixture("self-contained.abcarus-setlist.json"));
  assert.equal(lightweight.schema, SET_LIST_SCHEMA);
  assert.equal("embeddedAbc" in lightweight.items[0], false);
  assert.match(contained.items[0].embeddedAbc, /^X:12/m);
  assert.equal(contained.items[0].snapshot.capturedAt, "2026-08-20T12:00:00.000Z");
  assert.equal(contained.items[0].snapshot.sourceFileModifiedAt, "2026-08-20T11:55:00.000Z");
  assert.equal(contained.items[0].performance.transposeSemitones, 2);
  assert.equal(contained.items[0].export.pageBreakBefore, true);
});

test("canonical portable documents satisfy the v2 JSON Schema", () => {
  const schema = readFixture("../../../docs/schemas/abcarus.setlist.v2.schema.json");
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: false });
  const validate = ajv.compile(schema);
  for (const name of ["lightweight.abcarus-setlist.json", "self-contained.abcarus-setlist.json"]) {
    const canonical = JSON.parse(serializeSetListDocument(readFixture(name)));
    assert.equal(validate(canonical), true, `${name}: ${ajv.errorsText(validate.errors)}`);
  }
});

test("Favorites preserve membership metadata and convert removals to tombstones", () => {
  const source = readFixture("lightweight.abcarus-setlist.json");
  const item = structuredClone(source.items[0]);
  const favorites = normalizeSetListDocument({
    ...source,
    id: "favorites",
    title: "Favorites",
    kind: "favorites",
    items: [item],
  });
  assert.equal(favorites.kind, "favorites");
  assert.equal(favorites.favoriteMemberships.length, 1);
  assert.equal(favorites.favoriteMemberships[0].present, true);

  const removed = normalizeSetListDocument({
    ...favorites,
    updatedAt: "2026-08-21T12:00:00.000Z",
    items: [],
  });
  assert.equal(removed.items.length, 0);
  assert.equal(removed.favoriteMemberships[0].present, false);
  assert.equal(removed.favoriteMemberships[0].changedAt, "2026-08-21T12:00:00.000Z");

  const schema = readFixture("../../../docs/schemas/abcarus.setlist.v2.schema.json");
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: false });
  const validate = ajv.compile(schema);
  assert.equal(validate(JSON.parse(serializeSetListDocument(removed))), true, ajv.errorsText(validate.errors));
});

test("Favorites implementations satisfy the canonical v1 tune-key fixtures", () => {
  const fixture = readFavoritesContractFixture();
  assert.equal(fixture.contractVersion, FAVORITES_CONTRACT_VERSION);
  for (const testCase of fixture.tuneKeyCases) {
    assert.equal(canonicalFavoriteTuneKey(testCase.tune), testCase.expected, testCase.id);
    assert.equal(rendererFavoriteTuneKey(testCase.tune), testCase.expected, `${testCase.id} (renderer)`);
  }
});

test("Favorites merge satisfies the canonical v1 fixtures in either direction", () => {
  const fixture = readFavoritesContractFixture();
  for (const testCase of fixture.mergeCases) {
    const left = materializeFavoritesDocument(testCase.left, fixture.itemCatalog);
    const right = materializeFavoritesDocument(testCase.right, fixture.itemCatalog);
    const expected = {
      activeItemIds: [...testCase.expected.activeItemIds].sort(),
      states: testCase.expected.states,
    };
    assert.deepEqual(favoriteMergeSemantics(mergeFavoriteDocuments(left, right)), expected, testCase.id);
    assert.deepEqual(favoriteMergeSemantics(mergeFavoriteDocuments(right, left)), expected, `${testCase.id} (reversed)`);
  }
});

test("all Set List writes use the canonical v2 print presentation", () => {
  const source = readFixture("self-contained.abcarus-setlist.json");
  source.print.titlePage = true;
  source.print.tuneIndex = "incipits";
  source.print.numberTunes = true;
  source.print.indexQrCodes = true;
  const v2 = JSON.parse(serializeSetListDocument(source));
  const schema = readFixture("../../../docs/schemas/abcarus.setlist.v2.schema.json");
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: false });
  const validate = ajv.compile(schema);
  assert.equal(validate(v2), true, ajv.errorsText(validate.errors));
  assert.equal(v2.schema, SET_LIST_SCHEMA);
  assert.deepEqual(v2.print, {
    headerText: source.print.headerText,
    pageBreaks: source.print.pageBreaks,
    compact: source.print.compact,
    titlePage: true,
    tuneIndex: "incipits",
    numberTunes: true,
    indexQrCodes: true,
  });
});

test("print presentation helpers do not mutate source ABC", () => {
  const source = "X:7\nT:Example\nM:4/4\nL:1/8\nQ:1/4=120\nP:AB\nK:C\nV:1 treble nm=\"Lead\"\n[P:A] z8|x2|[P:B] \"Am\"CDEF|GABc|cBAG|FEDC|\n";
  const numbered = numberSetListTuneTitle(source, 3);
  assert.match(numbered, /^T:3\. Example$/m);
  assert.equal(source.includes("3. Example"), false);
  const incipit = buildSetListIncipitAbc(source, 4);
  assert.match(incipit, /^%%singleline 1$/m);
  assert.match(incipit, /^%%trimsvg 1$/m);
  assert.match(incipit, /^%%stretchlast 0$/m);
  assert.match(incipit, /^%%topspace 0$/m);
  assert.match(incipit, /^%%musicspace 0$/m);
  assert.match(incipit, /^%%scale \.72$/m);
  assert.match(incipit, /^%%leftmargin 0$/m);
  assert.match(incipit, /^%%rightmargin 0$/m);
  assert.match(incipit, /^%%writefields Q 0$/m);
  assert.doesNotMatch(incipit, /^Q:/m);
  assert.doesNotMatch(incipit, /Lead|"Am"|\[P:|^P:/m);
  assert.match(incipit, /^M:4\/4$/m);
  assert.match(incipit, /CDEF/);
  assert.doesNotMatch(incipit, /z8|x2/);
  assert.doesNotMatch(incipit, /GABc/);
  assert.match(buildSetListCoverMarkup({ title: "Concert", itemCount: 2 }), /Concert/);
  assert.match(
    formatSetListPrintUpdatedAt("2026-08-20T12:05:00.000Z", "en-US"),
    /Aug 20, 2026, \d{1,2}:05 [AP]M/,
  );
  const index = buildSetListIndexMarkup({
    title: "Concert",
    numberTunes: true,
    entries: [{ title: "Example", key: "Gm", meter: "4/4", tempo: "Q: 1/4=90", practiceNote: "Start softly", incipitSvg: "<svg></svg>", sourceUrl: "https://example.com", qrDataUrl: "data:image/png;base64,x" }],
  });
  assert.match(index, /1\./);
  assert.doesNotMatch(index, /Play in/);
  assert.match(index, /K: Gm - M: 4\/4 - Q: 1\/4=90/);
  assert.match(index, /Start softly/);
  assert.match(index, /<svg><\/svg>/);
  assert.match(index, /data:image\/png;base64,x/);
  assert.match(index, /grid-template-columns:24px minmax\(145px,.8fr\) minmax\(280px,2fr\) 28px/);
  assert.match(index, /grid-template-columns:1fr/);
  const compactIndex = buildSetListIndexMarkup({ title: "Concert", entries: [{ title: "Example" }] });
  assert.match(compactIndex, /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  const titlePage = buildSetListTitlePageMarkup({
    title: "Concert",
    itemCount: 1,
    updatedAt: "2026-08-20T12:05:00.000Z",
    locale: "en-US",
    entries: [{ title: "Example" }],
  });
  assert.equal((titlePage.match(/class="print-tune/g) || []).length, 1);
  assert.match(titlePage, /class="print-tune set-list-title-page"/);
  assert.ok(titlePage.indexOf("Concert") < titlePage.indexOf("Index"));
  assert.ok(titlePage.indexOf("Index") < titlePage.indexOf("Example"));
  assert.equal(formatSetListIndexTempo('X:1\nQ:"Slow" 1/4=120\nK:C\nC|', 0.75), "Q: 1/4=90");
});

test("keeps duplicate tune occurrences as independent items", () => {
  const source = readFixture("lightweight.abcarus-setlist.json");
  const duplicate = structuredClone(source.items[0]);
  duplicate.id = "item-encore";
  duplicate.performance.transposeSemitones = 2;
  source.items.push(duplicate);
  const document = normalizeSetListDocument(source);
  assert.equal(document.items.length, 2);
  assert.equal(document.items[0].tune.contentHash, document.items[1].tune.contentHash);
  assert.notEqual(document.items[0].id, document.items[1].id);
  assert.equal(document.items[1].performance.transposeSemitones, 2);
});

test("three-way merge preserves independent item edits and combines conflicting notes", () => {
  const base = normalizeSetListDocument(readFixture("lightweight.abcarus-setlist.json"));
  const local = structuredClone(base);
  const remote = structuredClone(base);
  local.items[0].notes = "Desktop fingering";
  local.items[0].performance.transposeSemitones = 2;
  remote.items[0].notes = "Tablet cue";
  remote.items.push({
    ...structuredClone(remote.items[0]),
    id: "mobile-added-item",
    notes: "Added on tablet",
  });

  const merged = mergeSetListDocuments(base, local, remote, {
    nowIso: () => "2030-01-01T00:00:00.000Z",
  });

  assert.equal(merged.items.length, 2);
  assert.equal(merged.items[0].performance.transposeSemitones, 2);
  assert.match(merged.items[0].notes, /Desktop fingering/);
  assert.match(merged.items[0].notes, /Tablet cue/);
  assert.equal(merged.items[1].id, "mobile-added-item");
});

test("portable document serialization drops unknown fields", () => {
  const source = readFixture("lightweight.abcarus-setlist.json");
  source.internalWindowState = { selectedTab: 4 };
  source.items[0].runtimeResolution = "FOUND_EXACT";
  const serialized = serializeSetListDocument(source);
  const parsed = JSON.parse(serialized);
  assert.equal(parsed.internalWindowState, undefined);
  assert.equal(parsed.items[0].runtimeResolution, undefined);
  assert.equal(serialized.endsWith("\n"), true);
});

test("migrates pre-freeze locator aliases and writes only canonical fields", () => {
  const source = readFixture("lightweight.abcarus-setlist.json");
  source.name = "Legacy Gig";
  delete source.title;
  source.items[0].tune.tuneIdHint = "/legacy/session.abc::7";
  source.items[0].tune.sourcePath = "/legacy/session.abc";
  source.items[0].tune.xNumber = "7";
  source.items[0].tune.group = "Session";
  delete source.items[0].tune.source;
  delete source.items[0].tune.groups;
  source.items[0].links = [{ type: "youtube", url: "https://example.com", label: "Legacy" }];
  source.items[0].export = { include: false, pageBreakBefore: true };
  source.items[0].performance.tempoScale = 0;
  const parsed = JSON.parse(serializeSetListDocument(source));
  assert.equal(parsed.title, "Legacy Gig");
  assert.deepEqual(parsed.items[0].tune.source, {
    locatorHint: "/legacy/session.abc::7",
    pathHint: "/legacy/session.abc",
    xNumberHint: "7",
  });
  assert.deepEqual(parsed.items[0].tune.groups, ["Session"]);
  assert.deepEqual(parsed.items[0].links, [{ kind: "youtube", url: "https://example.com", label: "Legacy" }]);
  assert.deepEqual(parsed.items[0].export, { includeInPdf: false, pageBreakBefore: true });
  assert.equal(parsed.items[0].performance.tempoScale, 1);
});

test("defines item export inclusion and page-break precedence", () => {
  const items = [
    { text: "X:1\nK:C\nC|\n", export: { includeInPdf: true, pageBreakBefore: false } },
    { text: "X:2\nK:C\nD|\n", export: { includeInPdf: false, pageBreakBefore: true } },
  ];
  assert.deepEqual(getPrintableSetListItems(items), [items[0]]);
  assert.equal(shouldInjectNewPageBeforeTune(items[1].text, {
    mode: "none",
    idx: 1,
    pageBreakBefore: true,
  }), true);
  assert.equal(shouldInjectNewPageBeforeTune(items[1].text, {
    mode: "perTune",
    idx: 1,
    pageBreakBefore: false,
  }), true);
  assert.equal(shouldInjectNewPageBeforeTune(items[0].text, {
    mode: "none",
    idx: 0,
    pageBreakBefore: true,
  }), false);
  const abc = buildSetListExportAbc({
    items,
    pageBreaks: "none",
    ensureXNumberInAbc: (text) => text,
  });
  assert.match(abc, /C\|\n%%newpage\nX:2/);
  const leadingEmpty = buildSetListExportAbc({
    items: [
      { text: "", export: { pageBreakBefore: false } },
      { text: "X:9\nK:C\nE|\n", export: { pageBreakBefore: true } },
    ],
    pageBreaks: "perTune",
    ensureXNumberInAbc: (text, number) => text.replace(/^X:\d+/m, `X:${number}`),
  });
  assert.match(leadingEmpty, /^X:1/m);
  assert.doesNotMatch(leadingEmpty, /^%%newpage/m);
});

test("applies the Set List Header after the embedded source header", () => {
  const header = composeSetListRenderHeader(
    "%%leftmargin .5cm\n%%rightmargin .5cm\n",
    "% Generated by ABCarus Set List\n%%leftmargin 0\n%%rightmargin 0\n",
  );
  assert.ok(header.indexOf("%%leftmargin .5cm") < header.indexOf("%%leftmargin 0"));
  assert.ok(header.indexOf("%%rightmargin .5cm") < header.indexOf("%%rightmargin 0"));
  assert.equal(header.match(/Generated by ABCarus Set List/g)?.length, 1);
});

test("namespaces SVG definitions once per Set List tune", () => {
  const tuneSvg = [
    '<svg><defs><path id="stdef" d="m0 0h779.5"/></defs><use xlink:href="#stdef"/></svg>',
    '<svg><use href="#stdef"/><g style="clip-path:url(#stdef)"></g></svg>',
  ].join("\n");
  const first = namespaceSetListSvgIds(tuneSvg, "set-list-1");
  const second = namespaceSetListSvgIds(tuneSvg, "set-list-2");
  assert.match(first, /id="set-list-1-stdef"/);
  assert.match(first, /xlink:href="#set-list-1-stdef"/);
  assert.match(first, /href="#set-list-1-stdef"/);
  assert.match(first, /url\(#set-list-1-stdef\)/);
  assert.doesNotMatch(first, /["#]stdef/);
  assert.match(second, /id="set-list-2-stdef"/);
  assert.notEqual(first, second);
});

await test("captures only the source file preamble as embedded header context", async () => {
  const content = "%%titleformat T\nX:1\nT:First\nK:C\nC|\n%%between-tunes\nX:2\nT:Second\nK:D\nD|\n";
  const secondStart = content.indexOf("X:2");
  const adapter = createSetListRendererAdapter({
    findTuneById: () => ({
      file: { path: "/music/set.abc", headerText: "%%titleformat T\n", updatedAtMs: 1787227200000 },
      tune: { startOffset: secondStart, endOffset: content.length, xNumber: "2", title: "Second" },
    }),
    readFile: async () => ({ ok: true, data: content }),
  });
  const captured = await adapter.buildItemForTuneId("/music/set.abc::2");
  assert.equal(captured.headerText, "%%titleformat T\n");
  assert.match(captured.text, /^X:2/m);
  assert.doesNotMatch(captured.headerText, /between-tunes/);
  assert.equal(captured.sourceFileModifiedAt, "2026-08-20T12:00:00.000Z");
});

await test("docked Set List activation uses the canonical Library tune pipeline", async () => {
  const abc = "X:7\nT:Source Tune\nC:Composer\nK:C\nC|\n";
  const contentHash = await hashSetListAbc(abc, webcrypto);
  const tune = {
    id: "/music/source.abc::0",
    startOffset: 0,
    endOffset: abc.length,
    xNumber: "7",
    title: "Source Tune",
    composer: "Composer",
  };
  const file = { path: "/music/source.abc", tunes: [tune] };
  const selected = [];
  const adapter = createSetListRendererAdapter({
    findTuneById: (id) => id === tune.id ? { tune, file } : null,
    getLibraryIndex: () => ({ files: [file] }),
    getTuneText: async () => abc,
    selectTune: async (id) => { selected.push(id); return { ok: true }; },
  });
  const item = {
    tune: {
      title: "Source Tune",
      composer: "Composer",
      source: { locatorHint: tune.id, pathHint: file.path, xNumberHint: "7" },
      contentHash,
    },
    embeddedAbc: abc,
  };
  const result = await adapter.activateItemSource(item);
  assert.equal(result.status, SET_LIST_RESOLUTION.FOUND_EXACT);
  assert.deepEqual(selected, [tune.id]);
});

await test("stale offset locator resolves the moved tune instead of the tune now occupying its X", async () => {
  const intendedAbc = "X:19\nT:Intended Tune\nC:Composer\nK:C\nC|\n";
  const wrongAbc = "X:12\nT:Different Tune\nC:Other\nK:D\nD|\n";
  const contentHash = await hashSetListAbc(intendedAbc, webcrypto);
  const wrong = { id: "/music/source.abc::100", xNumber: "12", title: "Different Tune", composer: "Other" };
  const intended = { id: "/music/source.abc::200", xNumber: "19", title: "Intended Tune", composer: "Composer" };
  const file = { path: "/music/source.abc", tunes: [wrong, intended] };
  const adapter = createSetListRendererAdapter({
    findTuneById: (id) => id === wrong.id ? { tune: wrong, file } : null,
    getLibraryIndex: () => ({ files: [file] }),
    getTuneText: async (tune) => tune === intended ? intendedAbc : wrongAbc,
  });
  const result = await adapter.resolveItemSource({
    tune: {
      title: "Intended Tune",
      composer: "Composer",
      source: { locatorHint: wrong.id, pathHint: file.path, xNumberHint: "12" },
      contentHash,
    },
    embeddedAbc: intendedAbc,
  });
  assert.equal(result.status, SET_LIST_RESOLUTION.FOUND_EXACT);
  assert.equal(result.candidate.tuneId, intended.id);
});

await test("opening a modified Library source refreshes the Set List key", async () => {
  const sourceTuneId = "/music/source.abc::0";
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.v1" ? {
      version: "1",
      items: [{
        id: "item",
        sourcePath: "/music/source.abc",
        xNumber: "1",
        title: "Source Tune",
        key: "none",
        text: "X:1\nT:Source Tune\nK:none\nC|\n",
      }],
    } : null,
    writeStorage: () => true,
    activateItemSource: async () => ({
      status: "FOUND_MODIFIED",
      opened: true,
      candidate: { tuneId: sourceTuneId },
    }),
    buildItemForTuneId: async () => ({
      sourcePath: "/music/source.abc",
      xNumber: "1",
      title: "Source Tune",
      key: "D",
      text: "X:1\nT:Source Tune\nK:D\nD|\n",
      headerText: "",
    }),
    applyPerformanceView: async () => true,
  });

  assert.equal(await feature.activateItemAtIndex(0), true);
  assert.equal(feature.getState().items[0].originalKey, "D");
  assert.equal(feature.getState().items[0].performanceKey, "D");
  assert.equal(feature.getState().dirty, true);
});

await test("Refresh from Library updates modified Set List sources on demand", async () => {
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.v1" ? {
      version: "1",
      items: [{
        id: "item",
        sourcePath: "/music/source.abc",
        xNumber: "1",
        title: "Source Tune",
        key: "none",
        text: "X:1\nT:Source Tune\nK:none\nC|\n",
      }],
    } : null,
    writeStorage: () => true,
    resolveItemSource: async () => ({
      status: "FOUND_MODIFIED",
      candidate: { tuneId: "/music/source.abc::0" },
    }),
    buildItemForTuneId: async () => ({
      sourcePath: "/music/source.abc",
      xNumber: "1",
      title: "Source Tune",
      key: "D",
      text: "X:1\nT:Source Tune\nK:D\nD|\n",
      headerText: "",
    }),
  });

  assert.deepEqual(await feature.refreshFromLibrarySources(), { updated: 1, missing: 0 });
  assert.equal(feature.getState().items[0].originalKey, "D");
  assert.equal(feature.getState().items[0].performanceKey, "D");
  assert.equal(feature.getState().dirty, true);
});

await test("Refresh saves an opened Set List automatically", async () => {
  const setListPath = "/sets/current.abcarus-setlist.json";
  const portable = normalizeSetListDocument(readFixture("self-contained.abcarus-setlist.json"));
  portable.items = [portable.items[0]];
  portable.items[0].tune.source = {
    locatorHint: "/music/source.abc::0",
    pathHint: "/music/source.abc",
    xNumberHint: "1",
  };
  portable.items[0].tune.key = "none";
  portable.items[0].embeddedAbc = "X:1\nT:Source Tune\nK:none\nC|\n";
  let written = "";
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.recentPaths.v1" ? [setListPath] : null,
    writeStorage: () => true,
    readFile: async (path) => path === setListPath
      ? { ok: true, data: serializeSetListDocument(portable) }
      : { ok: false, error: "missing" },
    writeFile: async (_path, data) => { written = data; return { ok: true }; },
    resolveItemSource: async () => ({
      status: "FOUND_MODIFIED",
      candidate: { tuneId: "/music/source.abc::0" },
    }),
    buildItemForTuneId: async () => ({
      sourcePath: "/music/source.abc",
      xNumber: "1",
      title: "Source Tune",
      key: "D",
      text: "X:1\nT:Source Tune\nK:D\nD|\n",
      headerText: "",
    }),
  });

  assert.equal(await feature.restoreLastSetList(), true);
  assert.deepEqual(await feature.refreshFromLibrarySources(), { updated: 1, missing: 0 });
  assert.match(written, /"key": "D"/);
  assert.equal(feature.getState().dirty, false);
});

await test("mobile sync reloads a matching clean Set List but preserves dirty work", async () => {
  const setListPath = "/sets/current.abcarus-setlist.json";
  const initial = normalizeSetListDocument(readFixture("lightweight.abcarus-setlist.json"));
  let diskDocument = structuredClone(initial);
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.recentPaths.v1" ? [setListPath] : null,
    writeStorage: () => true,
    readFile: async (path) => path === setListPath
      ? { ok: true, data: serializeSetListDocument(diskDocument) }
      : { ok: false, error: "missing" },
    buildItemForTuneId: async () => ({
      sourcePath: "/music/local.abc",
      xNumber: "2",
      title: "Unsaved Desktop Tune",
      key: "C",
      text: "X:2\nT:Unsaved Desktop Tune\nK:C\nC|\n",
      headerText: "",
    }),
  });

  assert.equal(await feature.restoreLastSetList(), true);
  diskDocument.items[0].notes = "Added on Mobile";
  diskDocument.updatedAt = "2030-01-01T00:00:00.000Z";
  assert.equal(await feature.reloadSyncedSetList({ ids: [initial.id] }), true);
  assert.equal(feature.getState().items[0].notes, "Added on Mobile");

  assert.equal(await feature.addTuneById("/music/local.abc::2"), true);
  diskDocument.items[0].notes = "Newer mobile note";
  assert.equal(feature.getState().dirty, true);
  assert.equal(await feature.reloadSyncedSetList({ ids: [initial.id] }), false);
  assert.equal(feature.getState().items[0].notes, "Added on Mobile");
});

await test("Set List Save merges an external conflict without trapping unsaved work", async () => {
  const setListPath = "/sets/current.abcarus-setlist.json";
  const files = new Map([
    [setListPath, serializeSetListDocument(readFixture("lightweight.abcarus-setlist.json"))],
  ]);
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.recentPaths.v1" ? [setListPath] : null,
    writeStorage: () => true,
    readFile: async (path) => files.has(path)
      ? { ok: true, data: files.get(path) }
      : { ok: false, error: "missing" },
    writeFile: async (path, data, options = {}) => {
      if (Object.prototype.hasOwnProperty.call(options, "expectedData")
        && files.get(path) !== options.expectedData) {
        return { ok: false, conflict: true, error: "File changed on disk." };
      }
      files.set(path, data);
      return { ok: true };
    },
    resolveSaveConflict: async () => "merge",
  });

  assert.equal(await feature.restoreLastSetList(), true);
  assert.equal(feature.updatePracticeNote(0, "Keep this Desktop note"), true);
  const mobileDocument = JSON.parse(files.get(setListPath));
  mobileDocument.items[0].notes = "Keep this Mobile note";
  mobileDocument.items[0].performance.transposeSemitones = 3;
  mobileDocument.updatedAt = "2030-01-01T00:00:00.000Z";
  files.set(setListPath, serializeSetListDocument(mobileDocument));
  assert.equal(await feature.saveSetList(), true);
  assert.equal(feature.getState().dirty, false);
  assert.match(files.get(setListPath), /Keep this Desktop note/);
  assert.match(files.get(setListPath), /Keep this Mobile note/);
  assert.equal(JSON.parse(files.get(setListPath)).items[0].performance.transposeSemitones, 3);
});

await test("Refresh promotes a trusted lightweight path and X match to a current snapshot", async () => {
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.v1" ? {
      version: "1",
      items: [{
        id: "mobile-item",
        sourcePath: "Armenian_Tunes.abc",
        xNumber: "12",
        title: "Զանգեզուրի Պար",
        key: "none",
        text: "",
      }],
    } : null,
    writeStorage: () => true,
    resolveItemSource: async () => ({
      status: "FOUND_STRONG",
      matchedBy: "source",
      candidate: { tuneId: "/music/Armenian_Tunes.abc::120" },
    }),
    buildItemForTuneId: async () => ({
      sourcePath: "/music/Armenian_Tunes.abc",
      xNumber: "12",
      title: "Զանգեզուրի Պար",
      key: "D",
      text: "X:12\nT:Զանգեզուրի Պար\nK:D\nD|\n",
      headerText: "",
    }),
  });

  assert.deepEqual(await feature.refreshFromLibrarySources(), { updated: 1, missing: 0 });
  assert.equal(feature.getState().items[0].originalKey, "D");
  assert.equal(feature.getState().items[0].performanceKey, "D");
});

await test("mobile relative source paths activate the matching Desktop tune", async () => {
  const abc = "X:35\nT:Նազանի\nK:C\nC|\n";
  const tune = { id: "/music/Armenian_Tunes.abc::35", xNumber: "35", title: "Նազանի", composer: "" };
  const file = { path: "/music/Armenian_Tunes.abc", tunes: [tune] };
  const selected = [];
  const adapter = createSetListRendererAdapter({
    getLibraryIndex: () => ({ files: [file] }),
    getTuneText: async () => abc,
    selectTune: async (id) => { selected.push(id); return { ok: true }; },
  });
  const result = await adapter.activateItemSource({
    tune: {
      title: "Նազանի",
      composer: "",
      source: { pathHint: "Armenian_Tunes.abc", xNumberHint: "35" },
      contentHash: "",
    },
  });
  assert.equal(result.status, SET_LIST_RESOLUTION.FOUND_STRONG);
  assert.equal(result.matchedBy, "source");
  assert.deepEqual(selected, [tune.id]);
});

await test("dirty source tune cannot be snapshotted without saving", async () => {
  let reads = 0;
  const adapter = createSetListRendererAdapter({
    getCurrentDocDirty: () => true,
    getActiveTuneId: () => "active",
    confirmUnsavedChanges: async () => "dont_save",
    findTuneById: () => ({ file: { path: "/music/a.abc" }, tune: { startOffset: 0, endOffset: 8, xNumber: "1" } }),
    readFile: async () => { reads += 1; return { ok: true, data: "X:1\nK:C\n" }; },
  });
  assert.equal(await adapter.buildItemForTuneId("active"), null);
  assert.equal(reads, 0);
});

test("converts the current snapshot workspace without losing ABC", () => {
  let id = 0;
  const converted = convertLegacySetListState({
    version: "1",
    pageBreaks: "auto",
    compact: true,
    headerText: "%%stretchlast 0\n",
    items: [{
      id: "old-item",
      sourcePath: "/music/a.abc",
      xNumber: "7",
      title: "Old Tune",
      composer: "Composer",
      text: "X:7\nT:Old Tune\nK:C\nC|\n",
    }],
  }, {
    makeId: () => `generated-${++id}`,
    nowIso: () => "2026-08-20T12:00:00.000Z",
  });
  assert.equal(converted.title, "Imported Set List");
  assert.equal(converted.print.pageBreaks, "auto");
  assert.equal(converted.items[0].id, "old-item");
  assert.match(converted.items[0].embeddedAbc, /^X:7/m);
  assert.equal(converted.items[0].embeddedHeaderAbc, undefined);
  assert.equal(converted.items[0].tune.source.pathHint, "/music/a.abc");
});

await test("legacy Set List remains clean until the user changes it", async () => {
  const legacyState = {
    version: "1",
    items: [{
      id: "old-item",
      sourcePath: "/music/a.abc",
      xNumber: "7",
      title: "Old Tune",
      text: "X:7\nT:Old Tune\nK:C\nC|\n",
    }],
  };
  let confirmCalls = 0;
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.v1" ? legacyState : null,
    writeStorage: () => true,
    getActiveTuneId: () => "/music/b.abc::1",
    buildItemForTuneId: async () => ({
      sourcePath: "/music/b.abc",
      xNumber: "1",
      title: "New Tune",
      text: "X:1\nT:New Tune\nK:C\nD|\n",
      sourceFileModifiedAt: "2026-08-20T11:55:00.000Z",
    }),
    nowIso: () => "2026-08-20T12:00:00.000Z",
    confirmUnsavedChanges: async () => {
      confirmCalls += 1;
      return "cancel";
    },
  });

  assert.equal(feature.getState().title, "Previous Set List");
  assert.equal(feature.getState().dirty, false);
  feature.open();
  feature.close();
  assert.equal(await feature.prepareToLeave("opening another Set List"), true);
  assert.equal(confirmCalls, 0);

  assert.equal(await feature.addTuneById("/music/b.abc::1"), true);
  assert.equal(feature.getState().items.length, 2);
  assert.equal(feature.getState().dirty, true);
  assert.equal(await feature.prepareToLeave("opening another Set List"), false);
  assert.equal(confirmCalls, 1);
});

test("practice notes remain visible and editable in the Set List state", () => {
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.v1" ? {
      version: "1",
      items: [{ id: "item", sourcePath: "/music/a.abc", xNumber: "1", title: "Tune", text: "X:1\nK:C\nC|\n" }],
    } : null,
    writeStorage: () => true,
  });
  assert.equal(feature.updatePracticeNote(0, "  Start softly.  "), true);
  assert.equal(feature.getState().items[0].notes, "Start softly.");
  assert.equal(feature.getState().dirty, true);
});

await test("clearing a practice note is saved before leaving the Set List", async () => {
  const sourcePath = "/sets/practice.abcarus-setlist.json";
  const source = serializeSetListDocument({
    schema: SET_LIST_SCHEMA,
    id: "practice-list",
    title: "Practice",
    createdAt: "2026-08-25T10:00:00.000Z",
    updatedAt: "2026-08-25T10:00:00.000Z",
    print: { headerText: "", pageBreaks: "perTune", compact: false },
    items: [{
      id: "practice-item",
      tune: {
        title: "Tune",
        composer: "",
        key: "C",
        source: { locatorHint: "/music/a.abc::1", pathHint: "/music/a.abc", xNumberHint: "1" },
        contentHash: "",
      },
      performance: { transposeSemitones: 0, tempoScale: 1 },
      notes: "Start softly.",
      links: [],
      export: { includeInPdf: true, pageBreakBefore: false },
    }],
  });
  let written = "";
  const feature = createSetListFeature({
    showOpenSetListDialog: async () => sourcePath,
    readFile: async () => ({ ok: true, data: source }),
    writeFile: async (_path, data) => { written = data; return { ok: true }; },
    confirmUnsavedChanges: async () => "save",
  });

  assert.equal(await feature.openSetList(), true);
  assert.equal(feature.updatePracticeNote(0, ""), true);
  assert.equal(feature.getState().dirty, true);
  assert.equal(await feature.prepareToLeave("quitting"), true);
  assert.equal(JSON.parse(written).items[0].notes, "");
  assert.equal(feature.getState().dirty, false);
});

await test("Set List performance transposition is saved per occurrence", async () => {
  const files = new Map();
  let applied = null;
  let sourceKey = "C";
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.v1" ? {
      version: "1",
      items: [{ id: "item", sourcePath: "/music/a.abc", xNumber: "1", title: "Tune", text: "X:1\nK:C\nC|\n" }],
    } : null,
    writeStorage: () => true,
    showSaveSetListDialog: async () => "/sets/performance.abcarus-setlist.json",
    writeFile: async (path, data) => { files.set(path, data); return { ok: true }; },
    activateItemSource: async () => ({
      status: "FOUND_EXACT",
      opened: true,
      candidate: { tuneId: "/music/a.abc::1" },
    }),
    buildItemForTuneId: async () => ({
      sourcePath: "/music/a.abc",
      xNumber: "1",
      title: "Tune",
      key: sourceKey,
      text: `X:1\nK:${sourceKey}\n${sourceKey}|\n`,
      headerText: "",
    }),
    applyPerformanceView: async (view) => { applied = view; return true; },
  });
  assert.equal(await feature.updatePerformance(0, { transposeSemitones: 3 }), true);
  assert.equal(feature.getState().items[0].transposeSemitones, 3);
  assert.equal(feature.getState().items[0].performanceKey, "Eb");
  assert.equal(applied.transposeSemitones, 3);
  assert.match(applied.text, /^K:Eb$/m);
  assert.equal(feature.getState().dirty, false);
  assert.match(files.get("/sets/performance.abcarus-setlist.json"), /"transposeSemitones": 3/);
  sourceKey = "D";
  assert.equal(await feature.updatePerformance(0, { transposeSemitones: 0 }), true);
  assert.equal(feature.getState().items[0].originalKey, "D");
  assert.equal(feature.getState().items[0].performanceKey, "D");
  assert.equal(feature.getState().items[0].transposeSemitones, 0);
  assert.match(files.get("/sets/performance.abcarus-setlist.json"), /"key": "D"/);
  await feature.updatePerformance(0, { transposeSemitones: 200 });
  assert.equal(feature.getState().items[0].transposeSemitones, 48);
});

test("Set List performance view transposes notation and has a reversible original key", () => {
  const source = "X:1\nT:Tune\nK:C\n\"C\" C D E F|\n";
  const raised = buildSetListPerformanceView({ sourceText: source, transposeSemitones: 2 });
  assert.equal(raised.ok, true);
  assert.match(raised.text, /^K:D$/m);
  assert.match(raised.text, /"D" D E F G\|/);
  const original = buildSetListPerformanceView({ sourceText: source, transposeSemitones: 0 });
  assert.equal(original.text, source);
  assert.equal(clampSetListTransposeSemitones(200), 48);
});

test("refreshing a Set List snapshot resets its override and preserves occurrence metadata", () => {
  const previous = {
    id: "occurrence",
    performance: { transposeSemitones: 3, tempoScale: 1.25 },
    notes: "Start softly",
    links: [{ kind: "web", url: "https://example.com" }],
    export: { includeInPdf: false, pageBreakBefore: true },
  };
  const replacement = {
    id: "new-id",
    tune: { title: "Transposed" },
    embeddedAbc: "X:1\nK:D\nD|\n",
    performance: { transposeSemitones: 0, tempoScale: 1 },
    notes: "",
    links: [],
    export: { includeInPdf: true, pageBreakBefore: false },
  };
  const merged = mergeSetListSnapshotAfterSourceSave(previous, replacement);
  assert.equal(merged.id, "occurrence");
  assert.equal(merged.performance.transposeSemitones, 0);
  assert.equal(merged.performance.tempoScale, 1.25);
  assert.equal(merged.notes, "Start softly");
  assert.deepEqual(merged.export, previous.export);
});

await test("saving a Library source refreshes matching Set List items and preserves occurrence overrides", async () => {
  let sourceKey = "none";
  const portable = normalizeSetListDocument(readFixture("self-contained.abcarus-setlist.json"));
  portable.items = [structuredClone(portable.items[0]), structuredClone(portable.items[0])];
  portable.items[0].id = "first";
  portable.items[1].id = "second";
  for (const item of portable.items) {
    item.tune.title = "Tune";
    item.tune.key = "none";
    item.tune.source = {
      locatorHint: "/music/a.abc::0",
      pathHint: "/music/a.abc",
      xNumberHint: "12",
    };
    item.embeddedAbc = "X:12\nT:Tune\nK:none\nC|\n";
  }
  portable.items[0].performance.transposeSemitones = 2;
  portable.items[0].notes = "Practice slowly";
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.recentPaths.v1" ? ["/sets/current.json"] : null,
    writeStorage: () => true,
    readFile: async (path) => path === "/sets/current.json"
      ? { ok: true, data: serializeSetListDocument(portable) }
      : { ok: false, error: "missing" },
    buildItemForTuneId: async (tuneId) => ({
      sourcePath: "/music/a.abc",
      xNumber: "12",
      title: "Tune",
      key: sourceKey,
      text: `X:12\nT:Tune\nK:${sourceKey}\nD|\n`,
      headerText: "",
      sourceTuneId: tuneId,
    }),
  });

  assert.equal(await feature.restoreLastSetList(), true);
  sourceKey = "D";
  assert.equal(await feature.syncSourceTuneAfterSave("/music/a.abc::new", {
    previousTuneId: "/music/a.abc::0",
  }), true);
  const state = feature.getState();
  assert.equal(state.items[0].originalKey, "D");
  assert.equal(state.items[0].performanceKey, "E");
  assert.equal(state.items[0].transposeSemitones, 2);
  assert.equal(state.items[0].notes, "Practice slowly");
  assert.equal(state.items[1].originalKey, "D");
  assert.equal(state.dirty, true);
  assert.deepEqual(state.dirtyReasons, ["source updates"]);
});

await test("saving a different tune that inherited an X number does not replace a Set List item", async () => {
  const portable = normalizeSetListDocument(readFixture("self-contained.abcarus-setlist.json"));
  portable.items = [portable.items[0]];
  portable.items[0].tune.title = "Intended Tune";
  portable.items[0].tune.source = {
    locatorHint: "/music/a.abc::old-offset",
    pathHint: "/music/a.abc",
    xNumberHint: "12",
  };
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.recentPaths.v1" ? ["/sets/current.json"] : null,
    writeStorage: () => true,
    readFile: async (path) => path === "/sets/current.json"
      ? { ok: true, data: serializeSetListDocument(portable) }
      : { ok: false, error: "missing" },
    buildItemForTuneId: async () => ({
      sourcePath: "/music/a.abc",
      xNumber: "12",
      title: "Different Tune",
      key: "D",
      text: "X:12\nT:Different Tune\nK:D\nD|\n",
      headerText: "",
    }),
  });

  assert.equal(await feature.restoreLastSetList(), true);
  assert.equal(await feature.syncSourceTuneAfterSave("/music/a.abc::new-offset", {
    previousTuneId: "/music/a.abc::old-offset",
  }), false);
  assert.equal(feature.getState().items[0].title, "Intended Tune");
});

await test("opening a Set List occurrence applies one derived view to Editor Score and playback source", async () => {
  let applied = null;
  const performanceViewStates = [];
  const document = readFixture("self-contained.abcarus-setlist.json");
  document.items = [document.items[0]];
  document.items[0].id = "item";
  document.items[0].tune.source = {
    locatorHint: "/music/a.abc::1",
    pathHint: "/music/a.abc",
    xNumberHint: "1",
  };
  document.items[0].performance.transposeSemitones = 2;
  document.print.headerText = "%%titleformat P-1 T0 C1, Q-1 T0 O1, R-1 T0 H1\n";
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.recentPaths.v1" ? ["/sets/performance.json"] : null,
    writeStorage: () => true,
    readFile: async (path) => path === "/sets/performance.json"
      ? { ok: true, data: serializeSetListDocument(document) }
      : { ok: false, error: "missing" },
    getActiveTuneId: () => "/music/a.abc::1",
    activateItemSource: async () => ({
      status: "FOUND_EXACT",
      opened: true,
      candidate: { tuneId: "/music/a.abc::1" },
    }),
    buildItemForTuneId: async () => ({
      sourcePath: "/music/a.abc",
      xNumber: "1",
      title: "Tune",
      text: "X:1\nT:Tune\nK:C\nC D|\n",
      headerText: "%%stretchlast 0\n",
    }),
    applyPerformanceView: async (view) => { applied = view; return true; },
    onPerformanceViewStateChange: (context) => performanceViewStates.push(context),
  });
  assert.equal(await feature.restoreLastSetList(), true);
  assert.equal(await feature.activateItemAtIndex(0), true);
  assert.equal(applied.transposeSemitones, 2);
  assert.match(applied.text, /^K:D$/m);
  assert.match(applied.text, /D E\|/);
  assert.ok(applied.headerText.indexOf("%%stretchlast 0") < applied.headerText.indexOf("%%titleformat P-1"));
  assert.equal(feature.getActivePerformanceOverride().text, applied.text);
  assert.equal(feature.isPerformanceViewActive(), true);
  assert.equal(performanceViewStates.length, 1);
  assert.equal(performanceViewStates[0].sourceTuneId, "/music/a.abc::1");
  feature.clearActiveItem();
  assert.equal(feature.isPerformanceViewActive(), false);
  assert.equal(performanceViewStates.at(-1), null);
});

await test("read-only Set List transpose changes only the occurrence", async () => {
  const sourceText = "X:1\nT:Tune\nK:C\nC D|\n";
  let applied = null;
  let overrideChanges = 0;
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.v1" ? {
      version: "1",
      items: [{ id: "item", sourcePath: "/music/a.abc", xNumber: "1", title: "Tune", text: sourceText }],
    } : null,
    writeStorage: () => true,
    getActiveTuneId: () => "/music/a.abc::1",
    activateItemSource: async () => ({
      status: "FOUND_EXACT",
      opened: true,
      candidate: { tuneId: "/music/a.abc::1" },
    }),
    buildItemForTuneId: async () => ({
      sourcePath: "/music/a.abc",
      xNumber: "1",
      title: "Tune",
      key: "C",
      text: sourceText,
      headerText: "",
      sourceFileModifiedAt: "2026-08-25T12:00:00.000Z",
    }),
    applyPerformanceView: async (view) => { applied = view; return true; },
    onPerformanceOverrideChange: () => { overrideChanges += 1; },
    nowIso: () => "2026-08-25T12:00:00.000Z",
  });
  assert.equal(await feature.activateItemAtIndex(0), true);
  assert.equal(await feature.adjustActivePerformanceTranspose(-1), true);
  assert.equal(feature.getState().items[0].transposeSemitones, -1);
  assert.equal(feature.getState().dirty, true);
  assert.equal(applied.transposeSemitones, -1);
  assert.match(applied.text, /^K:B$/m);
  assert.match(sourceText, /^K:C$/m);
  assert.equal(overrideChanges, 1);
});

test("resolves exact content independently of its old path", () => {
  const item = readFixture("lightweight.abcarus-setlist.json").items[0];
  const result = resolveSetListItem(item, [{
    sourcePath: "/moved/session.abc",
    xNumber: "18",
    title: "Cooley's",
    composer: "Traditional",
    contentHash: item.tune.contentHash,
  }]);
  assert.equal(result.status, SET_LIST_RESOLUTION.FOUND_EXACT);
  assert.equal(result.candidate.sourcePath, "/moved/session.abc");
});

test("reports modified missing and ambiguous resolution fixtures", () => {
  const cases = readFixture("resolution-cases.json");
  for (const fixture of Object.values(cases)) {
    const result = resolveSetListItem(fixture.item, fixture.candidates);
    assert.equal(result.status, fixture.expected);
  }
  assert.equal(Boolean(cases.missingEmbedded.item.embeddedAbc), true);
  assert.equal(Boolean(cases.missingLinked.item.embeddedAbc), false);
});

test("rejects unknown Set List schema versions", () => {
  assert.equal(normalizeSetListDocument({ schema: "abcarus.setlist.v3", id: "future" }), null);
});

await test("hashes ABC portably across line endings", async () => {
  const fixture = readFixture("hash-contract.json");
  const base = await hashSetListAbc(fixture.baseText, webcrypto);
  assert.equal(base, fixture.expectedHash);
  for (const equivalent of fixture.equivalentLineEndings) {
    assert.equal(await hashSetListAbc(equivalent, webcrypto), base);
  }
  for (const variant of fixture.significantVariants) {
    const hash = await hashSetListAbc(variant.text, webcrypto);
    assert.equal(hash, variant.expectedHash, variant.name);
    assert.notEqual(hash, base, variant.name);
  }
});

test("normalizes recent Set List paths without duplicate documents", () => {
  assert.deepEqual(normalizeRecentPaths(["/a.json", "/b.json", "/a.json", ""]), ["/a.json", "/b.json"]);
});

await test("Set List session saves atomically and detects an external change", async () => {
  const files = new Map();
  const storage = new Map();
  let sequence = 0;
  const session = createSetListSession({
    makeId: () => `id-${++sequence}`,
    nowIso: () => "2026-08-20T12:00:00.000Z",
    readStorage: (key) => storage.get(key) || null,
    writeStorage: (key, value) => { storage.set(key, value); return true; },
    readFile: async (path) => files.has(path)
      ? { ok: true, data: files.get(path) }
      : { ok: false, error: "missing" },
    writeFile: async (path, data, options = {}) => {
      if (Object.prototype.hasOwnProperty.call(options, "expectedData") && files.get(path) !== options.expectedData) {
        return { ok: false, conflict: true, error: "File changed on disk." };
      }
      files.set(path, data);
      return { ok: true };
    },
  });
  session.mutate((document) => { document.title = "Concert"; }, { reason: "title" });
  assert.equal(session.getState().dirty, true);
  assert.deepEqual(session.getState().dirtyReasons, ["title"]);
  session.mutate((document) => { document.print.compact = true; }, { reason: "layout" });
  session.mutate((document) => { document.print.pageBreaks = "auto"; }, { reason: "layout" });
  assert.deepEqual(session.getState().dirtyReasons, ["title", "layout"]);
  assert.equal((await session.save("/sets/concert.abcarus-setlist.json")).ok, true);
  assert.equal(session.getState().dirty, false);
  assert.deepEqual(session.getState().dirtyReasons, []);
  assert.deepEqual(session.getState().recentPaths, ["/sets/concert.abcarus-setlist.json"]);
  session.mutate((document) => { document.items.push({ id: "item", tune: { title: "A" } }); });
  files.set("/sets/concert.abcarus-setlist.json", "external change");
  const conflict = await session.save();
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  assert.equal(session.getState().dirty, true);
  const overwritten = await session.save(undefined, { overwriteExternal: true });
  assert.equal(overwritten.ok, true);
  assert.equal(session.getState().dirty, false);
  assert.match(files.get("/sets/concert.abcarus-setlist.json"), /"title": "Concert"/);
});

await test("Set List session opens a canonical portable document", async () => {
  const source = serializeSetListDocument(readFixture("self-contained.abcarus-setlist.json"));
  const session = createSetListSession({
    makeId: () => "generated",
    readFile: async () => ({ ok: true, data: source }),
  });
  const result = await session.open("/sets/saved.abcarus-setlist.json");
  assert.equal(result.ok, true);
  assert.equal(session.getState().document.title, "Saved Performance");
  assert.equal(session.getState().dirty, false);
});

await test("Set List panel visibility is persisted and restored", () => {
  const classes = new Set();
  const stored = new Map([["abcarus.setList.panelVisible.v1", true]]);
  const visibilityChanges = [];
  const feature = createSetListFeature({
    elements: {
      modal: {
        classList: {
          add: (name) => classes.add(name),
          remove: (name) => classes.delete(name),
          contains: (name) => classes.has(name),
        },
        addEventListener: () => {},
        setAttribute: () => {},
      },
    },
    readStorage: (key) => stored.get(key) ?? null,
    writeStorage: (key, value) => {
      stored.set(key, value);
      return true;
    },
    onPanelVisibilityChange: (visible) => visibilityChanges.push(visible),
  });

  assert.equal(feature.restorePanelVisibility(), true);
  assert.equal(classes.has("open"), true);
  assert.deepEqual(visibilityChanges, [true]);

  feature.close();
  assert.equal(classes.has("open"), false);
  assert.equal(stored.get("abcarus.setList.panelVisible.v1"), false);
  assert.deepEqual(visibilityChanges, [true, false]);
  assert.equal(feature.restorePanelVisibility(), false);
});

await test("restores the last Set List and uses its title for print and ABC export", async () => {
  const sourceDocument = readFixture("self-contained.abcarus-setlist.json");
  sourceDocument.schema = SET_LIST_SCHEMA;
  sourceDocument.print.headerText = "%%leftmargin 0\n";
  sourceDocument.print.titlePage = true;
  sourceDocument.print.tuneIndex = "incipits";
  sourceDocument.print.numberTunes = true;
  sourceDocument.print.indexQrCodes = true;
  sourceDocument.items[0].embeddedAbc = sourceDocument.items[0].embeddedAbc.replace(
    "C:Composer\n",
    "C:Composer\nF:https://example.com/song\nM:4/4\nL:1/8\nQ:1/4=120\n",
  );
  const source = serializeSetListDocument(sourceDocument);
  let abcSuggestedName = "";
  let exportedAbc = "";
  let printSuggestedName = "";
  let renderedHeaderText = "";
  const renderedAbc = [];
  let printMarkup = "";
  const feature = createSetListFeature({
    readStorage: (key) => key === "abcarus.setList.recentPaths.v1" ? ["/sets/saved.abcarus-setlist.json"] : null,
    writeStorage: () => true,
    readFile: async (path) => path === "/sets/saved.abcarus-setlist.json"
      ? { ok: true, data: source }
      : { ok: false, error: "missing" },
    saveAbc: async ({ suggestedName, content }) => {
      abcSuggestedName = suggestedName;
      exportedAbc = content;
      return true;
    },
    renderItemToSvg: async ({ abcText, headerText }) => {
      renderedHeaderText = headerText;
      renderedAbc.push(abcText);
      return { ok: true, svg: "<svg></svg>", blockText: "X:1\nK:C\nC|\n" };
    },
    createQrDataUrl: async () => "data:image/png;base64,qr",
    outputPrint: async ({ suggestedName, svgMarkup }) => {
      printSuggestedName = suggestedName;
      printMarkup = svgMarkup;
      return { ok: true };
    },
    sanitizeFileBaseName: (value) => String(value || "").trim(),
  });

  assert.equal(await feature.restoreLastSetList(), true);
  assert.equal(feature.getState().title, "Saved Performance");
  assert.equal(feature.getState().filePath, "/sets/saved.abcarus-setlist.json");
  assert.equal(await feature.exportAbc(), true);
  assert.equal(abcSuggestedName, "Saved Performance.abc");
  assert.match(exportedAbc, /^K:E$/m);
  assert.match(exportedAbc, /E F G A\|/);
  assert.equal(await feature.runPrintAction("pdf"), true);
  assert.equal(printSuggestedName, "Saved Performance");
  assert.ok(renderedHeaderText.indexOf("%%stretchlast 1") < renderedHeaderText.indexOf("%%leftmargin 0"));
  assert.match(renderedAbc[0], /^T:1\. Song A$/m);
  assert.match(renderedAbc[0], /^K:E$/m);
  assert.match(renderedAbc[0], /E F G A\|/);
  assert.match(renderedAbc[1], /^K:E$/m);
  assert.match(printMarkup, /class="print-tune set-list-title-page"/);
  assert.match(printMarkup, /class="set-list-cover"/);
  assert.match(printMarkup, /class="set-list-index"/);
  assert.equal((printMarkup.match(/class="print-tune/g) || []).length, 2);
  assert.ok(printMarkup.indexOf("set-list-title-page") < printMarkup.indexOf('<div class="print-tune"><svg>'));
  assert.doesNotMatch(printMarkup, /Play in E/);
  assert.match(printMarkup, /K: E - M: 4\/4 - Q: 1\/4=110\.4/);
  assert.match(printMarkup, /Use saved arrangement\./);
  assert.match(printMarkup, /data:image\/png;base64,qr/);
});
