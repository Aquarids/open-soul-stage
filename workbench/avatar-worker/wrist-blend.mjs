const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
function mean(ctx, x, y) {
  const data = ctx.getImageData(
    Math.round(x) - 3,
    Math.round(y) - 3,
    7,
    7,
  ).data;
  const rgb = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 200) {
      for (let c = 0; c < 3; c++) rgb[c] += data[i + c];
      n++;
    }
  return n ? rgb.map((v) => v / n) : null;
}
export function bindWrist(rig, ctx, arm, wrist, strip) {
  const skin = arm.getContext("2d");
  const [x, y, w, h] = strip;
  const color = mean(skin, wrist.center, wrist.y - 8);
  for (const id of ["paw", "point"]) {
    const anchor = rig.gestures?.[id],
      rect = rig.sprite[id];
    if (!anchor?.wrist || !rect) continue;
    const [left, top, width, height] = rect;
    const [cx, cy] = anchor.wrist;
    const hand = mean(ctx, left + cx, top + cy - 5);
    const pixels = ctx.getImageData(left, top, width, height),
      source = pixels.data.slice();
    for (let j = 0; j < height; j++) {
      const blend = smooth((j - cy + height * 0.29) / (height * 0.29));
      if (!blend) continue;
      const tuck = smooth((j - cy) / (height - cy));
      const scale = 1 - 0.13 * blend - 0.34 * tuck;
      for (let i = 0; i < width; i++) {
        const pos = (j * width + i) * 4,
          xx = Math.round(cx + (i - cx) / scale);
        if (xx < 0 || xx >= width) {
          pixels.data[pos + 3] = 0;
          continue;
        }
        const src = (j * width + xx) * 4;
        for (let c = 0; c < 3; c++)
          pixels.data[pos + c] =
            source[src + c] + (color && hand ? color[c] - hand[c] : 0) * blend;
        pixels.data[pos + 3] =
          source[src + 3] * (1 - smooth((tuck - 0.6) / 0.4));
      }
    }
    ctx.putImageData(pixels, left, top);
  }
  const dst = x + w + rig.wardrobe.blouse[2] + 16;
  const pixels = skin.getImageData(0, 0, w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const edge = Math.abs(i - wrist.center) / wrist.width;
      const fade = smooth((j - wrist.y + 6 + edge * 6) / 12);
      pixels.data[(j * w + i) * 4 + 3] *= 1 - fade;
    }
  ctx.putImageData(pixels, dst, y);
  rig.wardrobe.gripStrip = [dst, y, w, h];
}
