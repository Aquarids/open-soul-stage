import { createCanvas, loadImage } from "@napi-rs/canvas";
const digits = [
  "111101101101111",
  "010110010010111",
  "111001111100111",
  "111001111001111",
  "101101111001001",
  "111100111001111",
  "111100111101111",
  "111001001001001",
  "111101111101111",
  "111101111001111",
];
function label(c, x, y, v) {
  c.fillStyle = "rgba(255,255,255,.9)";
  c.fillRect(x - 2, y - 2, 28, 19);
  c.fillStyle = "#113e67";
  for (const ch of String(v)) {
    for (let i = 0; i < 15; i++)
      if (digits[+ch][i] === "1")
        c.fillRect(x + (i % 3) * 3, y + Math.floor(i / 3) * 3, 3, 3);
    x += 10;
  }
}
export async function landmarkView(bytes, box, guides = true) {
  const img = await loadImage(bytes);
  if (img.height < img.width || img.height / img.width > 2.5)
    throw Error("portrait required");
  if (
    box &&
    (!Array.isArray(box) ||
      box.length !== 4 ||
      box.some((v) => !Number.isFinite(v) || v < 0 || v > 1) ||
      box[2] <= box[0] ||
      box[3] <= box[1])
  )
    throw Error("invalid crop");
  const crop = box
    ? [
        Math.max(0, box[0] - 0.025),
        Math.max(0, box[1] - 0.02),
        Math.min(1, box[2] + 0.025),
        Math.min(1, box[3] + 0.02),
      ]
    : [0, 0, 1, 1];
  const [l, t, r, b] = crop,
    sw = (r - l) * img.width,
    sh = (b - t) * img.height;
  const scale = (box ? 960 : 1536) / Math.max(sw, sh);
  const w = Math.round(sw * scale),
    h = Math.round(sh * scale);
  if (Math.min(w, h) < 300) throw Error("small view");
  const surface = createCanvas(w, h),
    c = surface.getContext("2d");
  c.fillStyle = "white";
  c.fillRect(0, 0, w, h);
  c.drawImage(img, l * img.width, t * img.height, sw, sh, 0, 0, w, h);
  if (guides)
    for (let i = 1; i < 20; i++) {
      const x = Math.floor((i * w) / 20) + 0.5,
        y = Math.floor((i * h) / 20) + 0.5;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.strokeStyle = i % 2 ? "#046ca728" : "#03618969";
      c.stroke();
      if (i % 2 === 0) {
        for (const v of [5, h - 21]) label(c, x - 14, v, i * 50);
        for (const u of [4, w - 34]) label(c, u, y - 8, i * 50);
      }
    }
  return {
    crop,
    image:
      "data:image/png;base64," +
      surface.toBuffer("image/png").toString("base64"),
  };
}

export function refine(source, points, spec) {
  const { width: w, height: h } = source.canvas;
  const pixels = source.getImageData(0, 0, w, h).data;
  const solid = (x, y) =>
    x >= 0 && y >= 0 && x < w && y < h && pixels[4 * (y * w + x) + 3] > 95;
  const boxes = {};
  for (const [key, v] of Object.entries(spec.boxes)) {
    if (
      !Array.isArray(v) ||
      v.length !== 4 ||
      !v.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
      v[0] >= v[2] ||
      v[1] >= v[3]
    )
      throw Error("invalid part");
    boxes[key] = v.map((n, i) => Math.round(n * (i % 2 ? h : w)));
  }
  const spans = {},
    internal = new Set();
  const median = (arr) => arr.sort((a, b) => a - b)[Math.floor(arr.length / 2)];
  function crossSection(key, before, after, box) {
    const [x, y] = points[key];
    const angle = Math.atan2(after[1] - before[1], after[0] - before[0]);
    const dx = Math.cos(angle),
      dy = Math.sin(angle);
    const samples = [];
    for (let t = -12; t <= 12; t += 3) {
      const pixel = (d) => {
        const u = Math.round(x + t * dx - d * dy),
          v = Math.round(y + t * dy + d * dx);
        return solid(u, v) ? 4 * (v * w + u) : -1;
      };
      const mid = pixel(0);
      if (mid < 0) continue;
      const edge = (sign) => {
        for (let d = 1; d <= 88; d++) {
          const i = pixel(sign * d);
          if (i < 0) return d;
          if (d < 8) continue;
          const contrast = (j) =>
            j < 0 ||
            Math.max(
              ...[0, 1, 2].map((c) =>
                Math.abs(pixels[mid + c] - pixels[j + c]),
              ),
            ) > 52;
          if (
            contrast(i) &&
            contrast(pixel(sign * (d + 1))) &&
            contrast(pixel(sign * (d + 2)))
          )
            return d;
        }
      };
      const a = edge(-1),
        b = edge(1);
      if (a >= 7 && b >= 7 && a + b >= 24 && a + b <= 138)
        samples.push({ offset: (b - a) / 2, width: a + b });
    }
    if (samples.length < 5) return false;
    const delta = median(samples.map((v) => v.offset));
    const consistent = samples.filter((v) => Math.abs(v.offset - delta) <= 12);
    if (consistent.length < 5) return false;
    const u = Math.round(x - delta * dy),
      v = Math.round(y + delta * dx);
    if (
      !solid(u, v) ||
      u < box[0] - 24 ||
      u > box[2] + 24 ||
      v < box[1] - 32 ||
      v > box[3] + 32
    )
      return false;
    internal.add(key);
    points[key] = [u, v];
    spans[key] = median(consistent.map((v) => v.width));
    return true;
  }
  for (const s of ["L", "R"]) {
    for (const [joint, part] of [
      ["elbow", "fore"],
      ["wrist", "hand"],
      ["knee", "calf"],
      ["ankle", "shoe"],
    ]) {
      const key = joint + s,
        [x, y] = points[key];
      const candidates = [];
      for (let line = y - 8; line <= y + 8; line += 2) {
        let best;
        for (let i = 0; i < w;) {
          if (!solid(i, line)) {
            i++;
            continue;
          }
          const left = i++;
          while (i < w && solid(i, line)) i++;
          if (i - left < 12 || i - left > w * 0.24) continue;
          const center = (i + left) / 2;
          const distance = Math.abs(center - x);
          const bbox = boxes[part + s];
          if (
            distance < 70 &&
            center >= bbox[0] - 20 &&
            center <= bbox[2] + 20 &&
            (!best || distance < best.distance)
          )
            best = { center, distance, width: i - left };
        }
        if (best) candidates.push(best);
      }
      if (candidates.length < 4) {
        const [from, to] = {
          elbow: ["shoulder", "wrist"],
          wrist: ["elbow", "wrist"],
          knee: ["hip", "ankle"],
          ankle: ["knee", "ankle"],
        }[joint];
        if (
          crossSection(key, points[from + s], points[to + s], boxes[part + s])
        )
          continue;
        throw Error("unresolved contour " + key);
      }
      points[key][0] = Math.round(median(candidates.map((c) => c.center)));
      spans[key] = median(candidates.map((c) => c.width));
    }
  }
  for (const [key, [x, y]] of Object.entries(points)) {
    let coverage = 0;
    for (let dx = -8; dx <= 8; dx += 2)
      for (let dy = -8; dy <= 8; dy += 2) if (solid(x + dx, y + dy)) coverage++;
    if (coverage < 6) throw Error("off silhouette " + key);
  }
  return { boxes, spans, internal };
}

export function boundsOf(parts) {
  const bounds = {};
  for (const { canvas, x, y, w, h, id } of parts) {
    const data = canvas.getContext("2d").getImageData(0, 0, w, h).data;
    let left = w,
      top = h,
      right = 0,
      bottom = 0,
      count = 0;
    for (let i = 0; i < w * h; i++) {
      if (data[4 * i + 3] < 60) continue;
      const u = i % w,
        v = Math.floor(i / w);
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
      count++;
    }
    if (count < 8) throw Error("empty alpha " + id);
    bounds[id] = [x + left, y + top, x + right + 1, y + bottom + 1];
  }
  return bounds;
}
export function annotation(source, a, bounds, boxes) {
  const image = createCanvas(source.width, source.height),
    c = image.getContext("2d");
  c.fillStyle = "#f3f5f8";
  c.fillRect(0, 0, image.width, image.height);
  c.globalAlpha = 0.79;
  c.drawImage(source, 0, 0);
  c.globalAlpha = 1;
  c.strokeStyle = "#4c38947a";
  c.lineWidth = 1.6;
  c.setLineDash([6, 5]);
  for (const [l, t, r, b] of Object.values(boxes))
    c.strokeRect(l, t, r - l, b - t);
  c.setLineDash([]);
  c.strokeStyle = "#0c6867af";
  for (const [l, t, r, b] of Object.values(bounds))
    c.strokeRect(l, t, r - l, b - t);
  for (const s of ["L", "R"]) {
    c.lineWidth = 4;
    c.strokeStyle = "#ffbe4f";
    c.beginPath();
    for (const k of [
      "wrist" + s,
      "elbow" + s,
      "shoulder" + s,
      "neck",
      "waist",
      "hip" + s,
      "knee" + s,
      "ankle" + s,
    ])
      c.lineTo(...a[k]);
    c.stroke();
  }
  for (const [x, y] of Object.values(a).filter(Array.isArray)) {
    c.fillStyle = "#ff4144";
    c.strokeStyle = "white";
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(x, y, 6, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
  return image.toBuffer("image/png");
}
