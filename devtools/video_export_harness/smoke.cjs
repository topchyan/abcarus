const { app, ipcMain, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { promisify } = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const { registerVideoExport } = require("../../src/main/video_export");
const assert = require("node:assert/strict");

app.whenReady().then(async () => {
  const filePath = path.resolve(process.argv.at(-1));
  assert.equal(path.extname(filePath).toLowerCase(), ".mp4", "Provide a new MP4 destination.");
  registerVideoExport({
    ipcMain, path, fs,
    chooseOutput: async () => ({ filePath, timidity: "timidity", ffmpeg: "ffmpeg" }),
    runExecFile: (cmd, args) => exec(cmd, args, { timeout: 60000 }),
    copyOutput: (src, dest) => fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL),
    cleanup: dir => fs.promises.rm(dir, { recursive: true, force: true }),
  });
  const win = new BrowserWindow({
    show: false, webPreferences: { preload: path.resolve(__dirname, "../../src/preload.js") },
  });
  await win.loadFile(path.join(__dirname, "smoke.html"));
  const result = await win.webContents.executeJavaScript(`(async () => {
    const {createImportExportFeature} = await import("../../src/renderer/tools/import_export/import_export_feature.js");
    const text = [
      "X:1", "T:Два голоса", "M:4/4", "L:1/4", "Q:1/4=120", "V:S", "V:A", "K:C",
      "[V:S] |: z E F G | A G F E :|", "w: Ла ла ла ла ла ла ла",
      "[V:A] |: z C D E | F E D C :|", "w: Ла ла ла ла ла ла ла",
      "[V:S] [Q:1/4=100] G2 F E | D2 C2 |", "w: Ла ла ла ла ла",
      "[V:A] E2 D C | B,2 C2 |", "w: Ла ла ла ла ла", ""
    ].join("\\n");
    const status = [];
    const feature = createImportExportFeature({
      api: window.api, getEditorText: () => text, getPlaybackPayload: () => ({text}),
      getAbcCtor: () => window.abc2svg.Abc, setStatus: msg => status.push(msg),
      showSaveError: msg => status.push(msg),
    });
    await feature.exportVideo();
    return status;
  })()`);
  console.log(result);
  assert.equal(result.at(-1), "OK");
  const {stdout} = await exec("ffprobe", ["-v","error","-show_streams","-of","json",filePath]);
  const {streams} = JSON.parse(stdout);
  assert.equal(streams[0].codec_name, "h264");
  assert.equal(streams[0].width, 1920);
  assert.equal(streams[0].height, 1080);
  assert.equal(streams[1].codec_name, "aac");
  assert.ok(Math.abs(Number(streams[0].duration) - 13.8) < 0.08);
  console.log(streams.map(s => s.duration));
  assert.ok(Math.abs(streams[0].duration - streams[1].duration) < 0.2);
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
