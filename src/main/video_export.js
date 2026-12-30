const os = require("os");

function registerVideoExport({ ipcMain, fs, path, chooseOutput, runExecFile, copyOutput, cleanup }) {
  const sessions = new Map();

  ipcMain.handle("export:video:start", async (event, midi, name) => {
    const sender = event.sender;
    if (sessions.has(sender)) throw new Error("Video export already in progress.");
    if (!(midi instanceof Uint8Array) || !midi.length) throw new Error("Missing MIDI data.");
    const session = { times: [], busy: true };
    sessions.set(sender, session);
    session.close = async () => {
      if (sessions.get(sender) !== session) return;
      sessions.delete(sender);
      sender.removeListener("destroyed", session.close);
      sender.removeListener("render-process-gone", session.close);
      sender.removeListener("did-start-loading", session.close);
      if (session.dir) await cleanup(session.dir);
    };
    try {
      const output = await chooseOutput(event, name);
      if (!output || sender.isDestroyed()) {
        await session.close();
        return { canceled: true };
      }
      session.output = output;
      session.dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "abcarus-video-"));
      await fs.promises.writeFile(path.join(session.dir, "source.mid"), midi);
      if (sender.isDestroyed()) throw new Error("Video export interrupted.");
      sender.once("destroyed", session.close);
      sender.once("render-process-gone", session.close);
      sender.once("did-start-loading", session.close);
      session.busy = false;
      return { ok: true };
    } catch (error) {
      await session.close();
      throw error;
    }
  });

  function acquire(sender) {
    const session = sessions.get(sender);
    if (!session || session.busy) throw new Error("No idle video export.");
    session.busy = true;
    return session;
  }

  ipcMain.handle("export:video:frame", async ({ sender }, png, atMs) => {
    const session = acquire(sender);
    try {
      const { times, dir } = session;
      if (!Number.isSafeInteger(atMs) || atMs > 86400000 ||
          (times.length ? atMs <= times[times.length - 1] : atMs !== 0) ||
          !(png instanceof Uint8Array) || png.length > 16 * 1024 * 1024 ||
          !Buffer.from(png.buffer, png.byteOffset, png.byteLength).subarray(0, 8)
            .equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
        throw new Error("Invalid video frame.");
      }
      await fs.promises.writeFile(path.join(dir, `${times.length}.png`), png);
      times.push(atMs);
    } finally {
      session.busy = false;
    }
  });

  ipcMain.handle("export:video:end", async ({ sender }, commit) => {
    const session = acquire(sender);
    try {
      if (!commit) return { canceled: true };
      const { times, dir, output } = session;
      if (!times.length) throw new Error("No video frames.");
      const file = name => path.join(dir, name);
      const manifest = times.map((time, i) => {
        const duration = i + 1 < times.length ? (times[i + 1] - time) / 1000 : 0.04;
        return `file ${i}.png\nduration ${duration.toFixed(3)}\n`;
      }).join("");
      await fs.promises.writeFile(file("frames.txt"), manifest);
      await runExecFile(output.timidity, ["--preserve-silence", file("source.mid"), "-Ow", "-o", file("audio.wav")], 180000);
      await runExecFile(output.ffmpeg, [
        "-nostdin", "-v", "error", "-f", "concat", "-safe", "1", "-i", file("frames.txt"),
        "-i", file("audio.wav"), "-vf", "fps=25,tpad=stop_mode=clone:stop=-1",
        "-af", "apad", "-t", (times.at(-1) / 1000 + 1).toFixed(3), "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", file("output.mp4"),
      ], 3600000);
      await copyOutput(file("output.mp4"), output.filePath);
      return { ok: true };
    } finally {
      await session.close();
    }
  });
}

module.exports = { registerVideoExport };
