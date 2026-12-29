import { framesFromAlpha } from "../../src/modules/avatar/motion/side.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
export function transparent(ctx) {
  const { width: w, height: h } = ctx.canvas;
  const p = ctx.getImageData(0, 0, w, h).data;
  let clear = 0,
    opaque = 0,
    border = 0;
  for (let i = 0; i < w * h; i++) {
    const a = p[i * 4 + 3];
    if (a <= 8) {
      clear++;
      if (i < w || i >= w * (h - 1) || i % w === 0 || i % w === w - 1) border++;
    } else if (a >= 200) opaque++;
  }
  return (
    clear > w * h * 0.08 &&
    opaque > w * h * 0.01 &&
    border > (2 * w + 2 * h - 4) * 0.85
  );
}
export async function verifyAlpha(bytes, side = false) {
  const img = await loadImage(bytes);
  const canvas = createCanvas(320, 480),
    ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, 320, 480);
  if (!transparent(ctx)) return false;
  if (side) {
    const full = createCanvas(img.width, img.height).getContext("2d");
    full.drawImage(img, 0, 0);
    try {
      framesFromAlpha(full.getImageData(0, 0, img.width, img.height));
    } catch {
      return false;
    }
  }
  return true;
}
