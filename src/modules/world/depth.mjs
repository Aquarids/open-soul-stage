import { skyline } from "./skyline.mjs";
const clamp = (n) => Math.max(0, Math.min(1, n));
export function depthPlan(place) {
  const panes = place.indoor ? place.windows : [];
  if (place.indoor) {
    if (!panes.length) return { kind: "room", panes: [] };
    return {
      kind: "windows",
      panes,
      bounds: [
        Math.min(...panes.map((p) => p[0])),
        Math.min(...panes.map((p) => p[1])),
        Math.max(...panes.map((p) => p[2])),
        Math.max(...panes.map((p) => p[3])),
      ],
    };
  }
  const horizon = place.road ?? place.floor - 0.26;
  return {
    kind: "outdoor",
    edge:
      place.ground?.edge?.length === 5
        ? place.ground.edge
        : Array(5).fill(Math.min(0.84, Math.max(0.35, horizon))),
  };
}
export function splitBackdrop(create, base, place, distance) {
  const depth = place.indoor
    ? depthPlan(place)
    : (place.depth ?? depthPlan(place));
  if (depth.kind === "room") return;
  const w = base.naturalWidth || base.width,
    h = base.naturalHeight || base.height;
  if (!w || !h) return;
  const layer = create(w, h),
    ctx = layer.getContext("2d");
  const indoor = depth.kind === "windows";
  const [l, t, r, b] = depth.bounds ?? [0, 0, 1, 1];
  if (indoor && place.skyline && !distance) {
    if (place.skyline.balcony) {
      for (const edge of [l, r]) {
        const width = Math.round((r - l) * w * 0.26);
        const x = Math.round(edge * w) - (edge === l ? width : 0);
        ctx.drawImage(base, x, 0, width, h, x, 0, width, h);
        const fabric = ctx.getImageData(x, 0, width, h);
        const pixels = fabric.data;
        const folds = new Float32Array(width);
        for (let y = 0; y < Math.floor(h * b); y++)
          for (let col = 0; col < width; col++)
            folds[col] += pixels[(y * width + col) * 4 + 1] / Math.floor(h * b);
        for (let y = 0; y < h; y++) {
          const fade = clamp((b + 0.06 - y / h) / 0.09);
          for (let col = 0; col < width; col++) {
            const k = (y * width + col) * 4;
            const u = edge === l ? 1 - col / width : col / width;
            const lum = Math.min(folds[col] + 4, pixels[k + 1]);
            pixels[k] = lum + 57;
            pixels[k + 1] = lum + 73;
            pixels[k + 2] = lum + 105;
            pixels[k + 3] = 255 * fade * clamp((1 - u) * 2.3);
          }
        }
        ctx.putImageData(fabric, x, 0);
      }
    }
    const night = create(w, h);
    for (const surface of [layer, night])
      skyline(
        surface.getContext("2d"),
        w,
        h,
        depth.panes,
        depth.bounds,
        place.skyline.horizon,
        place.skyline.balcony,
        surface === night,
      );
    return { day: layer, night };
  }
  ctx.drawImage(base, 0, 0, w, h);
  if (indoor && distance)
    ctx.drawImage(distance, l * w, t * h, (r - l) * w, (b - t) * h);
  const pixels = ctx.getImageData(0, 0, w, h),
    a = pixels.data;
  const mask = new Uint8Array(w * h);
  if (indoor) {
    for (const [x0, y0, x1, y1] of depth.panes) {
      for (let y = Math.ceil(y0 * h); y < Math.floor(y1 * h); y++)
        mask.fill(255, y * w + Math.ceil(x0 * w), y * w + Math.floor(x1 * w));
    }
  } else {
    for (let x = 0; x < w; x++) {
      const u = (x / w) * 4,
        i = Math.floor(u);
      const end = depth.edge[i] + (depth.edge[i + 1] - depth.edge[i]) * (u - i);
      for (let y = 0; y < h * end; y++)
        mask[y * w + x] = Math.round(255 * clamp((end - y / h) / 0.08));
    }
  }
  let total = 0,
    n = 0;
  for (let k = 0; k < mask.length; k += 7)
    if (mask[k]) {
      total += (a[k * 4] + a[k * 4 + 1] * 2 + a[k * 4 + 2]) / 4;
      n++;
    }
  if (!n) return;
  const mean = total / n,
    brighten = clamp((148 - mean) / 110),
    darken = clamp((mean - 42) / 110);
  const nightSource = indoor && mean < 115;
  const dark = create(w, h),
    night = dark.getContext("2d"),
    nightImage = night.createImageData(w, h),
    d = nightImage.data;
  for (let k = 0; k < mask.length; k++) {
    const off = k * 4;
    a[off + 3] = d[off + 3] = mask[k];
    if (!mask[k]) continue;
    const y = (Math.floor(k / w) / h - t) / (b - t);
    const sky = clamp((0.68 - y) * 2);
    const lum = a[off] * 0.24 + a[off + 1] * 0.66 + a[off + 2] * 0.1;
    const day = brighten * (0.63 + sky * 0.29);
    const light = clamp((lum - 142) / 100) * clamp((a[off] - a[off + 2]) / 55);
    for (let j = 0; j < 3; j++) {
      const v = a[off + j];
      const fog = (j === 0 ? 124 : j === 1 ? 173 : 217) + (1 - sky) * 16;
      const shade =
        (j === 0 ? 6 : j === 1 ? 14 : 38) + lum * (j === 2 ? 0.29 : 0.16);
      d[off + j] = v + (shade - v) * darken * (1 - light * 0.75);
      a[off + j] = nightSource
        ? sky * [122, 183, 232][j] +
          (1 - sky) * [163, 181, 201][j] +
          Math.min(16, lum - mean) * 0.68
        : v * (1 - day * 0.8) +
          (fog + (lum - mean) * 0.52) * day -
          brighten *
            clamp((lum - mean - 53) / 60) *
            Math.max(0, v - mean) *
            0.53;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  night.putImageData(nightImage, 0, 0);
  return { day: layer, night: dark };
}
export function drawDistance(c, layers, viewport, day) {
  if (!layers) return;
  const { x, y, iw, ih } = viewport;
  c.save();
  if (day < 1) c.drawImage(layers.night, x, y, iw, ih);
  if (day > 0) {
    c.globalAlpha = day;
    c.drawImage(layers.day, x, y, iw, ih);
  }
  c.restore();
}
