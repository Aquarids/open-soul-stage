import { createCanvas, loadImage } from "@napi-rs/canvas";
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export async function mouthParts(bytes, center, box, span, features) {
  if (!bytes) return null;
  const sheet = await loadImage(bytes);
  const w = Math.floor(sheet.width / 2),
    h = Math.floor(sheet.height / 2);
  if (w < 32 || h < 32 || w * h > 4000000) throw Error("invalid mouth sheet");
  const cells = {},
    names = ["mouth", "mouthSmile", "mouthOpen", "mouthHush"];
  const base = features
    ? clamp(features.cornerR[0] - features.cornerL[0], span * 0.26, span * 0.43)
    : clamp(box ? box[2] - box[0] : 0, span * 0.35, span * 0.55);
  for (const [i, id] of names.entries()) {
    const cell = createCanvas(w, h),
      c = cell.getContext("2d");
    c.drawImage(sheet, -(i % 2) * w, -Math.floor(i / 2) * h);
    const p = c.getImageData(0, 0, w, h).data;
    const cols = new Uint32Array(w),
      rows = new Uint32Array(h);
    let count = 0,
      dark = 0;
    for (let k = 0; k < w * h; k++)
      if (p[k * 4 + 3] > 96) {
        cols[k % w]++;
        rows[Math.floor(k / w)]++;
        count++;
        if (p[k * 4] + p[k * 4 + 1] + p[k * 4 + 2] < 540) dark++;
      }
    const active = (n) => n >= Math.max(1, count * 0.00015);
    const x = cols.findIndex(active),
      y = rows.findIndex(active);
    const sw = cols.findLastIndex(active) - x + 1,
      sh = rows.findLastIndex(active) - y + 1;
    if (
      count < w * h * 0.001 ||
      dark < count * 0.04 ||
      sw < w * 0.13 ||
      sh < 2 ||
      count > w * h * 0.72 ||
      (id === "mouthOpen" && sh < sw * 0.18)
    )
      throw Error("invalid mouth sheet");
    const width = Math.round(base * [1, 1.12, 1.06, 0.72][i]);
    const height = Math.round(
      width *
        clamp(
          sh / sw,
          [0.15, 0.19, 0.43, 0.19][i],
          [0.34, 0.45, 0.85, 0.56][i],
        ),
    );
    const canvas = createCanvas(width, height),
      target = canvas.getContext("2d");
    target.imageSmoothingQuality = "high";
    target.drawImage(cell, x, y, sw, sh, 0, 0, width, height);
    cells[id] = {
      id,
      name: "嘴",
      x: Math.round(center[0] - width / 2),
      y: Math.round(center[1] - height / 2),
      w: width,
      h: height,
      canvas,
    };
  }
  if (
    features?.cornerL &&
    features?.cornerR &&
    center[1] - (features.cornerL[1] + features.cornerR[1]) / 2 > base * 0.045
  ) {
    const { canvas, w, h } = cells.mouth;
    const c = canvas.getContext("2d");
    c.clearRect(0, 0, w, h);
    c.drawImage(cells.mouthSmile.canvas, 0, 0, w, h);
  }
  return cells;
}
