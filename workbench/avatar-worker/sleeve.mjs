import { createCanvas } from "@napi-rs/canvas";
const median = (values) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
function runs(p, w, y) {
  const spans = [];
  let l = -1;
  for (let x = 0; x <= w; x++) {
    const ink = x < w && p[(y * w + x) * 4 + 3] > 120;
    if (ink && l < 0) l = x;
    if (!ink && l >= 0) {
      if (x - l > 1)
        spans.push({ x: l, end: x, width: x - l, center: (l + x) / 2 });
      l = -1;
    }
  }
  return spans;
}
export function thumbSide(image) {
  const { width: w, height: h, data: p } = image;
  const votes = [0, 0];
  for (let y = Math.round(h * 0.84); y < h * 0.921; y++) {
    const row = runs(p, w, y);
    if (row.length !== 2) continue;
    const [a, b] = row,
      ratio = Math.min(a.width, b.width) / Math.max(a.width, b.width);
    if (ratio > 0.6 || ratio < 0.12 || b.x - a.end < 2) continue;
    votes[+(b.width < a.width)]++;
  }
  const diff = votes[1] - votes[0];
  return Math.abs(diff) < Math.max(3, h * 0.012) ? 0 : Math.sign(diff);
}
function findWrist(image) {
  const { width: w, height: h, data: p } = image,
    rows = [];
  for (let y = Math.round(0.64 * h); y <= 0.84 * h; y++) {
    const spans = runs(p, w, y);
    if (spans.length === 1 && spans[0].width > 10)
      rows.push({ ...spans[0], y });
  }
  const best = rows.sort((a, b) => a.width - b.width).slice(0, 9);
  if (!best.length) throw Error("服装与原关节接合不足：手腕不可见");
  return best.sort((a, b) => a.y - b.y)[Math.floor(best.length / 2)];
}
export function opening(image, long) {
  const { width: w, height: h, data: p } = image;
  const shade = (x, y) => {
    const i = 4 * (y * w + x);
    return 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
  };
  const ends = [],
    depths = [],
    observed = [];
  for (let x = 0; x < w; x++) {
    let bottom = h - 1;
    while (bottom > 0 && p[4 * (bottom * w + x) + 3] < 120) bottom--;
    ends.push(bottom);
    if (Math.abs(x - w / 2) > w * 0.29 || bottom < 0.82 * h) continue;
    let strength = 0,
      depth = 0;
    for (let d = 5; d <= Math.min(w * 0.72, h * 0.38); d++) {
      const y = bottom - d;
      if (p[4 * (y * w + x) + 3] < 160) continue;
      const drop = shade(x, y - 2) - shade(x, y + 2);
      if (drop > strength) {
        depth = d;
        strength = drop;
      }
    }
    if (strength > 19) {
      depths.push(depth);
      observed[x] = bottom - depth;
    }
  }
  const depth = long
    ? 4
    : depths.length > w * 0.15
      ? median(depths)
      : Math.min(10, h * 0.05);
  const bottom = median(ends.slice(Math.floor(w * 0.35), Math.ceil(w * 0.65)));
  if (!bottom || bottom < h * 0.72) throw Error("服装格子缺少完整袖口");
  const edge = ends.map((end, x) => {
    const arc = bottom - depth + depth * 0.55 * ((x - w / 2) / (w * 0.46)) ** 2;
    const values = observed
      .slice(Math.max(0, x - 6), x + 7)
      .filter((y) => Math.abs(y - arc) < depth * 0.65);
    if (long) return clamp(end - 3, bottom - 11, bottom + 5);
    return values.length >= 6 ? median(values) : arc;
  });
  const radius = Math.max(1, Math.ceil(Math.min(w, depth) / 6));
  const smooth = edge.map((_, i) => {
    let sum = 0,
      weight = 0;
    for (
      let j = Math.max(0, i - radius);
      j <= Math.min(w - 1, i + radius);
      j++
    ) {
      const k = radius + 1 - Math.abs(j - i);
      sum += edge[j] * k;
      weight += k;
    }
    return sum / weight;
  });
  return { depth, bottom, edge: smooth };
}
function openingAt(tile) {
  const pic = tile.getContext("2d").getImageData(0, 0, tile.width, tile.height);
  const { depth, bottom } = opening(pic, false);
  return depth / (bottom - depth);
}
export function dressArm(
  source,
  sleeve,
  view,
  long,
  openShoulder = false,
  length,
  wristwear,
) {
  const w = 150,
    h = 540,
    skin = createCanvas(w, h),
    c = skin.getContext("2d");
  const paint = (flip) => {
    c.clearRect(0, 0, w, h);
    c.save();
    if (flip) {
      c.translate(w, 0);
      c.scale(-1, 1);
    }
    c.drawImage(source, 25, 12, 100, 528);
    c.restore();
    return c.getImageData(0, 0, w, h);
  };
  let data = paint(false);
  const original = thumbSide(data);
  const mirrored = view === 0 && original === 1;
  if (mirrored) data = paint(true);
  const thumb = thumbSide(data);
  if (view === 0 && thumb === 1)
    throw Error("服装与原关节接合不足：拇指朝向错误");
  const wrist = findWrist(data);
  const front = createCanvas(w, h),
    back = createCanvas(w, h);
  const g = front.getContext("2d"),
    bg = back.getContext("2d");
  if (!sleeve)
    return {
      arm: skin,
      skin,
      back,
      front,
      wrist,
      cuff: {
        start: 0,
        line: 0,
        bottom: 0,
        depth: 0,
        long: false,
        thumb,
        mirrored,
        original,
      },
    };
  const shoulder = Array.from({ length: Math.floor(wrist.y / 4) }, (_, y) =>
    runs(data.data, w, y),
  )
    .flat()
    .sort((a, b) => b.width - a.width)[0];
  const start =
      openShoulder && shoulder
        ? Math.round(12 + shoulder.width / 2)
        : view === 0
          ? 6
          : 0,
    end = long
      ? wrist.y + 6
      : Number.isFinite(length)
        ? Math.round(Math.max(start + 48, 48 + (wrist.y - 48) * length))
        : view === 0
          ? 229
          : 190;
  const lowerRim = !long && Number.isFinite(length) ? openingAt(sleeve) : 0;
  const bottomEdge = Math.min(
    wrist.y,
    Math.round(end + (end - start) * lowerRim),
  );
  g.drawImage(sleeve, 3, start, 144, bottomEdge - start);
  if (openShoulder && shoulder) {
    const raw = g.getImageData(0, 0, w, bottomEdge);
    const anchor = Math.min(bottomEdge - 1, Math.round(start + shoulder.width));
    const bands = runs(raw.data, w, anchor).sort((a, b) => b.width - a.width);
    if (bands.length && bands[0].width < shoulder.width) {
      const ratio = shoulder.width / bands[0].width;
      const pivot = bands[0].center;
      g.clearRect(0, 0, w, h);
      for (let row = start; row < bottomEdge; row++) {
        const t = clamp((row - anchor) / (bottomEdge - anchor), 0, 1);
        const scale = 1 + (Math.min(ratio, 1.6) - 1) * (1 - t) * (1 - t);
        g.drawImage(
          sleeve,
          0,
          ((row - start) * sleeve.height) / (bottomEdge - start),
          sleeve.width,
          sleeve.height / (bottomEdge - start),
          w / 2 + (3 - pivot) * scale,
          row,
          144 * scale,
          1,
        );
      }
    }
  }
  const cloth = g.getImageData(0, 0, w, bottomEdge);
  const { depth, bottom, edge } = opening(cloth, long);
  const line = bottom - depth;
  const at = runs(data.data, w, line).sort((a, b) => b.width - a.width)[0];
  if (!at) throw Error("服装与原关节接合不足：衣袖未覆盖手臂");
  const rear = bg.createImageData(w, bottomEdge);
  const rim = runs(cloth.data, w, Math.max(0, line - 4)).sort(
    (a, b) => b.width - a.width,
  )[0];
  if (!rim || rim.width < at.width * 0.65)
    throw Error("服装格子袖口与手臂无法接合");
  const shift = clamp(rim.center - at.center, -22, 22);
  c.clearRect(0, 0, w, h);
  c.drawImage(dataCanvas(data), shift, 0);
  wrist.center += shift;
  const contact = c.getImageData(0, 0, w, h);
  const fade = Math.max(7, depth * 0.84);
  const light = (i) =>
    (cloth.data[i] + 2 * cloth.data[i + 1] + cloth.data[i + 2]) / 4;
  const interior = [];
  for (let y = line + Math.round(depth / 2); y < bottom; y++)
    for (let x = Math.floor(w / 3); x < (w * 2) / 3; x++) {
      const i = 4 * (w * y + x);
      if (cloth.data[i + 3] > 128) interior.push(light(i));
    }
  const base = median(interior);
  const contrast = depth > w / 4 && base < 128 ? 128 + base / 4 : Infinity;
  for (let x = 0; x < w; x++) {
    const seam = edge[x];
    let cap = 0;
    if (openShoulder)
      while (cap < start && contact.data[(cap * w + x) * 4 + 3] < 128) cap++;
    for (let y = 0; y < seam + fade; y++) {
      const k = (y * w + x) * 4;
      if (openShoulder) {
        if (y < start && shoulder) {
          const coverage =
            view === 1
              ? 1
              : clamp(
                  1 - (x - shoulder.center - shift) / (shoulder.width / 2),
                  0,
                  1,
                );
          const t = clamp((y - cap) / Math.max(1, start - cap), 0, 1);
          contact.data[k + 3] *= 1 - coverage * (1 - t * t * (3 - 2 * t));
        }
        if (view === 0 && shoulder && y < start + shoulder.width) {
          const inner = clamp(
            ((shoulder.center + shift - x) / shoulder.width) * 2,
            0,
            1,
          );
          const mix = clamp((y - start) / shoulder.width, 0, 1);
          contact.data[k + 3] *= 1 - inner * (1 - mix);
        }
        continue;
      }
      if (y < seam - 14) {
        contact.data[k + 3] = 0;
        continue;
      }
      const shade = 1 - 0.11 * clamp(1 - (y - seam) / fade, 0, 1) ** 2;
      for (let ch = 0; ch < 3; ch++) contact.data[k + ch] *= shade;
    }
    for (let y = Math.max(0, Math.floor(seam)); y < bottomEdge; y++) {
      const k = (y * w + x) * 4;
      if (!cloth.data[k + 3]) continue;
      rear.data.set(cloth.data.subarray(k, k + 4), k);
      const ornament = clamp((light(k) - contrast + 40) / 40, 0, 1);
      cloth.data[k + 3] *= Math.max(ornament, clamp(seam + 1 - y, 0, 1));
    }
  }
  c.putImageData(contact, 0, 0);
  if (wristwear) {
    const width = wrist.width * 1.25;
    const height = Math.min(
      width,
      (width * wristwear.height) / wristwear.width,
    );
    c.drawImage(
      wristwear,
      wrist.center - width / 2,
      wrist.y - height,
      width,
      height,
    );
  }
  g.clearRect(0, 0, w, h);
  g.putImageData(cloth, 0, 0);
  bg.putImageData(rear, 0, 0);
  const composite = createCanvas(w, h),
    out = composite.getContext("2d");
  for (const layer of [back, skin, front]) out.drawImage(layer, 0, 0);
  const alpha = out.getImageData(0, 0, w, h).data;
  for (let y = line - 7; y <= bottom + 5; y++) {
    if (
      !runs(alpha, w, y).some(
        (r) => r.x < rim.center - 4 && r.end > rim.center + 4,
      )
    )
      throw Error("服装与原关节接合不足：袖口断开");
  }
  return {
    arm: composite,
    skin,
    back,
    front,
    wrist,
    cuff: { start, line, bottom, depth, long, thumb, mirrored, original },
  };
}
function dataCanvas(image) {
  const c = createCanvas(image.width, image.height);
  c.getContext("2d").putImageData(image, 0, 0);
  return c;
}
