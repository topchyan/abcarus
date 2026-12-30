// FFmpeg's image demuxer uses 25 fps. Round absolute times, never durations.
export function videoFrames({ timeline, anchors }) {
  const changes = new Map([[0, []]]);
  function change(frame, box, delta) {
    if (!changes.has(frame)) changes.set(frame, []);
    changes.get(frame).push({ box, delta });
  }
  for (const event of timeline.events) {
    const box = anchors.get(event.sourceOffset);
    if (!box) continue;
    const start = Math.round(event.startMs / 40);
    change(start, box, 1);
    change(Math.max(start + 1, Math.round(event.endMs / 40)), box, -1);
  }
  // Generated accompaniment may continue after the last visible note.
  const end = Math.round(timeline.durationMs / 40);
  if (!changes.has(end)) changes.set(end, []);
  const active = new Map();
  const frames = [];
  let system = 0;
  for (const [frame, updates] of [...changes].sort(([a], [b]) => a - b)) {
    for (const { box, delta } of updates) {
      const count = (active.get(box) || 0) + delta;
      if (count) active.set(box, count);
      else active.delete(box);
      if (delta > 0) system = box.system;
    }
    const boxes = [...active.keys()].filter(box => box.system === system);
    frames.push({ atMs: frame * 40, system, boxes });
  }
  return frames;
}

async function loadSystem({ svg }) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawSystem(ctx, image, bars, boxes, y, scale) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  ctx.save();
  ctx.translate((1920 - width * scale) / 2, y);
  ctx.scale(scale, scale);
  ctx.drawImage(image, 0, 0);
  if (boxes.length) {
    const focus = boxes[boxes.length - 1];
    const center = focus.x + focus.width / 2;
    const left = bars.filter(x => x < center).pop() ?? 0;
    const right = bars.find(x => x > center) ?? width;
    ctx.fillStyle = "rgba(34, 139, 230, .10)";
    ctx.fillRect(left, 0, right - left, height);
    ctx.fillStyle = "rgba(0, 162, 190, .34)";
    for (const box of boxes) {
      ctx.beginPath();
      ctx.roundRect(box.x - 1, box.y - 1, box.width + 2, box.height + 2, 3);
      ctx.fill();
    }
  }
  ctx.restore();
}

export async function renderVideoFrames(score, send, setStatus) {
  const canvas = document.createElement("canvas");
  canvas.width = 1920;
  canvas.height = 1080;
  const ctx = canvas.getContext("2d", { alpha: false });
  const frames = videoFrames(score);
  const cache = new Map();
  function imageAt(index) {
    if (!cache.has(index)) cache.set(index, loadSystem(score.systems[index]));
    return cache.get(index);
  }
  let lastUpdate = -Infinity;
  for (const [i, frame] of frames.entries()) {
    const { system, boxes, atMs } = frame;
    for (const key of cache.keys()) if (key !== system && key !== system + 1) cache.delete(key);
    const current = await imageAt(system);
    const next = score.systems[system + 1] && await imageAt(system + 1);
    const scale = Math.min(1840 / current.naturalWidth, 860 / current.naturalHeight);
    const height = current.naturalHeight * scale;
    const preview = next && height + 76 + next.naturalHeight * scale <= 860 && next.naturalWidth <= current.naturalWidth;
    const y = preview ? 150 + (860 - height - 76 - next.naturalHeight * scale) / 2 : 580 - height / 2;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#162d42";
    ctx.textAlign = "center";
    ctx.font = "bold 48px serif";
    ctx.fillText(score.title, 960, 90, 1760);
    drawSystem(ctx, current, score.systems[system].bars, boxes, y, scale);
    if (preview) drawSystem(ctx, next, [], [], y + height + 76, scale);
    ctx.fillStyle = "#e3edf1";
    ctx.fillRect(0, 1068, 1920, 12);
    ctx.fillStyle = "#00869c";
    ctx.fillRect(0, 1068, 1920 * Math.min(1, atMs / score.timeline.durationMs), 12);
    const png = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("Could not render video frame.");
    await send(new Uint8Array(await png.arrayBuffer()), atMs);
    if (performance.now() - lastUpdate > 300) {
      setStatus(`Rendering video… ${i + 1}/${frames.length}`);
      lastUpdate = performance.now();
    }
  }
}
