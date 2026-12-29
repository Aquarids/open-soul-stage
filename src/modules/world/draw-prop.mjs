import { onRoad, wrap } from "./route.mjs";
export function bounds(o, img, v, offset = 0) {
  const [l, t, r, b] = o.src;
  const h = o.height * v.ih,
    w = (h * (r - l) * img.naturalWidth) / ((b - t) * img.naturalHeight);
  const cx = v.x + (offset ? onRoad(o.x, o.rate, offset) : o.x) * v.iw;
  return { cx, bottom: v.y + o.y * v.ih, w, h };
}
const supports = new WeakMap();
export function contactRuns({ width, height, data }) {
  const result = [];
  let start = -1,
    bottom = 0;
  for (let x = 0; x <= width; x++) {
    let y = height - 1;
    if (x < width)
      while (y > height * 0.68 && data[4 * (width * y + x) + 3] < 128) y--;
    if (x < width && y > height * 0.68) {
      if (start < 0) start = x;
      bottom = Math.max(bottom, y);
      continue;
    }
    if (start >= 0) {
      if (x - start >= width * 0.018 && x - start < width * 0.24)
        result.push({
          x: (x + start) / 2 / width - 0.5,
          y: (bottom + 1) / height - 1,
          width: (x - start) / width,
        });
      start = -1;
      bottom = 0;
    }
  }
  return result.length >= 2 && result.length <= 8 ? result : [];
}
export function prepareSupports(img, o, canvas) {
  let tiles = supports.get(img);
  if (!tiles) {
    tiles = new Map();
    supports.set(img, tiles);
  }
  const key = o.src.join(",");
  if (tiles.has(key)) return tiles.get(key);
  const [l, t, r, b] = o.src;
  const surface =
    canvas ??
    (typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(256, 256)
      : null);
  if (!surface) return [];
  const ctx = surface.getContext("2d"),
    w = img.naturalWidth,
    h = img.naturalHeight;
  ctx.clearRect(0, 0, 256, 256);
  ctx.drawImage(img, l * w, t * h, (r - l) * w, (b - t) * h, 0, 0, 256, 256);
  const points = contactRuns(ctx.getImageData(0, 0, 256, 256));
  tiles.set(key, points);
  return points;
}
export function drawProp(c, img, o, v, offset, t, wind, day, season) {
  const { cx, bottom, w, h } = bounds(o, img, v, offset);
  const [l, top, r, b] = o.src,
    iw = img.naturalWidth,
    ih = img.naturalHeight;
  for (const shift of o.rate ? [-v.iw, 0, v.iw] : [0]) {
    const x = cx + shift;
    if (x + w / 2 < 0 || x - w / 2 > v.w) continue;
    c.save();
    c.translate(x, bottom);
    if ((o.local || o.metric) && o.support === "floor") {
      const points = o.motion === "still" ? prepareSupports(img, o) : [];
      const shade = (dx, dy, rx, ry, color) => {
        c.save();
        c.translate(dx, dy);
        c.scale(rx, ry);
        const gradient = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, "#100f2100");
        c.fillStyle = gradient;
        c.fillRect(-1, -1, 2, 2);
        c.restore();
      };
      const y = ((o.contactY ?? o.y) - o.y) * v.ih;
      const footprint =
        o.metric && (o.metric.widthM / o.metric.heightM) * o.metric.contact * h;
      const half = Math.min(w * 0.55, (footprint || w) * 0.58);
      shade(0, y, half, half * 0.1, points.length ? "#140e2540" : "#140e2590");
      for (const p of points)
        shade(
          p.x * w,
          p.y * h,
          p.width * w * 1.12,
          Math.max(2, p.width * w * 0.26),
          "#100e20dd",
        );
    }
    const lit = o.motion === "glow" && o.on;
    if (lit) {
      const radius = h * (o.rate ? 0.45 : 1.6),
        cy = -h * (o.support === "ceiling" ? 0.13 : 0.77);
      const glow = c.createRadialGradient(0, cy, 0, 0, cy, radius);
      glow.addColorStop(0, "#ffe5a9bb");
      glow.addColorStop(0.35, "#ffc16c55");
      glow.addColorStop(1, "#ffa25100");
      c.save();
      c.globalCompositeOperation = "screen";
      c.globalAlpha = 0.86 - day * 0.32;
      c.fillStyle = glow;
      c.fillRect(-radius, cy - radius, 2 * radius, 2 * radius);
      c.restore();
    }
    if (o.motion === "sway" || o.motion === "hang") {
      const anchor =
        o.motion === "hang" ? -h : ((o.contactY ?? o.y) - o.y) * v.ih;
      c.translate(0, anchor);
      c.rotate(
        0.022 *
          wind *
          (Math.sin(t * 1.64 + o.index) + 0.24 * Math.sin(t * 2.4)),
      );
      c.translate(0, -anchor);
    }
    const seasonal =
      season === "autumn"
        ? " sepia(.65) saturate(1.55)"
        : season === "winter"
          ? " saturate(.26)"
          : season === "spring"
            ? " hue-rotate(-12deg)"
            : "";
    const brightness = lit
      ? 1
      : o.motion === "glow"
        ? 0.42
        : o.rate
          ? 0.61 + day * 0.39
          : 0.96;
    if (brightness !== 1 || seasonal)
      c.filter =
        "brightness(" +
        brightness +
        ")" +
        (o.motion === "sway" ? seasonal : "");
    c.drawImage(
      img,
      l * iw,
      top * ih,
      (r - l) * iw,
      (b - top) * ih,
      -w / 2,
      -h,
      w,
      h,
    );
    c.restore();
  }
}
export function pavement(c, bg, v, road, offset) {
  if (!bg.naturalWidth || !offset) return;
  const { x, y, ih, iw } = v;
  const rows = 56,
    h = (ih * (1 - road)) / rows,
    sy = (bg.naturalHeight * (1 - road)) / rows;
  c.save();
  c.imageSmoothingQuality = "low";
  for (let i = 0; i < rows; i++) {
    const z = i / rows,
      dy = y + road * ih + i * h,
      phase = wrap((offset * (0.48 + z * 0.93)) / 2) * 2;
    if (dy > v.h || dy + h < 0) continue;
    for (let j = 0; j < 3; j++) {
      const dx = x + (j - phase) * iw;
      if (dx + iw < 0 || dx > v.w) continue;
      c.save();
      c.translate(dx + (j % 2 ? iw : 0), dy);
      if (j % 2) c.scale(-1, 1);
      c.drawImage(
        bg,
        0,
        road * bg.naturalHeight + i * sy,
        bg.naturalWidth,
        sy,
        0,
        0,
        iw + 0.5,
        h + 1,
      );
      c.restore();
    }
  }
  c.restore();
}
