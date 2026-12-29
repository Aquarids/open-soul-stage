import { modelHeight, modelSpace } from "./model-space.mjs";
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const columns = 16,
  rows = 32;
export const turnGrid = [columns, rows];

function landmarks(image, frame, rig, side) {
  const { data, width: w, height: h } = image,
    [l, t, r, b] = frame;
  const x0 = Math.round(l * w),
    x1 = Math.round(r * w),
    y0 = Math.round(t * h),
    y1 = Math.round(b * h);
  const n = y1 - y0,
    m = x1 - x0;
  const counts = new Uint16Array(n),
    widths = new Uint16Array(n),
    channels = [0, 0, 0],
    hist = new Uint32Array(256);
  for (let j = 0; j < n; j++) {
    let left = x1,
      right = x0;
    for (let x = x0; x < x1; x++) {
      const i = 4 * ((y0 + j) * w + x);
      if (data[i + 3] < 128) continue;
      counts[j]++;
      left = Math.min(x, left);
      right = x;
      if (j > n * 0.09 && j < n * (side ? 0.45 : 0.24)) {
        let a = data[i],
          b = data[i + 1],
          c = data[i + 2],
          d = Math.max(a, b, c) - Math.min(a, b, c);
        if (d < 30) continue;
        hist[d]++;
        for (let k = 0; k < 3; k++) channels[k] += data[i + k];
      }
    }
    widths[j] = Math.max(0, right - left + 1);
  }
  const top = counts.findIndex((v) => v >= m * 0.009),
    bottom = counts.findLastIndex((v) => v >= m * 0.009);
  if (top < 0 || bottom - top < n * 0.5) return;
  const unit = side ? 800 / n : modelHeight / (bottom - top);
  let total = hist.reduce((a, b) => a + b, 0) * 0.51,
    cut = 0;
  while (total > 0 && cut < 255) total -= hist[cut++];
  const hi = channels.indexOf(Math.max(...channels)),
    lo = channels.indexOf(Math.min(...channels));
  let tip = 0,
    peak = 0,
    head = 0;
  for (let j = top; j < bottom; j++) {
    const y = (j - top) * unit;
    if (y > 137 && y < 210) head = Math.max(head, widths[j] * unit);
    if (y < 310 || y > modelHeight * 0.51) continue;
    if (y < 620) peak = Math.max(peak, widths[j] * unit);
    let matches = 0;
    for (let x = x0; x < x1; x++) {
      const k = 4 * ((y0 + j) * w + x);
      if (
        data[k + 3] >= 128 &&
        data[k + hi] - data[k + lo] > Math.max(cut * 1.04, 70)
      )
        matches++;
    }
    if (matches * unit > 64) tip = y;
  }
  const rect = rig.sprite?.hairBack;
  const goal = rect ? rect[5] + rect[3] - modelSpace.crown : 0;
  const hair =
    goal > 320 &&
    goal < 775 &&
    tip > 340 &&
    tip < goal * 1.45 &&
    tip > goal * 0.7 &&
    cut > 34;
  return {
    top: top / n,
    bottom: bottom / n,
    peak,
    head,
    tip: hair ? tip : 0,
    goal: hair ? goal : 0,
  };
}

const W = 112,
  H = 192;
function sample(image, frame, fit) {
  const [l, t, r, b, c] = frame,
    { width: w, height: h, data } = image;
  const scale = H / ((b - t) * h * (fit.bottom - fit.top));
  const light = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const row = Math.floor((t + fit.top * (b - t)) * h + y / scale);
    for (let x = 0; x < W; x++) {
      const col = Math.floor(c * w + (x - W / 2) / scale);
      if (col < l * w || col >= r * w) continue;
      const k = (row * w + col) * 4;
      light[y * W + x] =
        ((75 + data[k] * 0.23 + data[k + 1] * 0.49 + data[k + 2] * 0.28) *
          data[k + 3]) /
        330;
    }
  }
  return light;
}
function match(a, b) {
  const flow = new Float32Array((columns + 1) * (rows + 1) * 2);
  for (let j = 1; j < rows; j++)
    for (let i = 1; i < columns; i++) {
      const x = Math.round((i * W) / columns),
        y = Math.round((j * H) / rows),
        idx = y * W + x;
      let min = 255,
        max = 0;
      for (let k = -2; k <= 2; k++)
        for (let m = -2; m <= 2; m++) {
          const v = a[idx + k * W + m];
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      if (max - min < 6) continue;
      let best = Infinity,
        X = 0,
        Y = 0;
      for (let dy = -3; dy <= 3; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          let score = 12 * (dx * dx + 2 * dy * dy);
          for (let k = -2; k <= 2; k++)
            for (let m = -2; m <= 2; m++) {
              const p = idx + k * W + m;
              score += Math.abs(a[p] - b[p + dy * W + dx]);
            }
          if (score < best) {
            best = score;
            X = dx;
            Y = dy;
          }
        }
      const q = 2 * (j * (columns + 1) + i);
      flow[q] = X;
      flow[q + 1] = Y;
    }
  const result = flow.slice();
  for (let j = 1; j < rows; j++)
    for (let i = 1; i < columns; i++)
      for (let k = 0; k < 2; k++) {
        const p = 2 * (j * (columns + 1) + i) + k;
        result[p] =
          (4 * flow[p] +
            flow[p - 2] +
            flow[p + 2] +
            flow[p - 2 * (columns + 1)] +
            flow[p + 2 * (columns + 1)]) /
          8;
      }
  return result;
}
export function fitTurnSheet(image, frames, rig, index) {
  if (index === 3) return [landmarks(image, frames[0], rig, true)];
  const fits = frames.map((f) => landmarks(image, f, rig, false));
  const pics = fits.map((f, i) => f && sample(image, frames[i], f));
  for (let i = 0; i < fits.length; i++) {
    const fit = fits[i];
    if (!fit) continue;
    if (i > 0 && pics[i - 1]) fit.prev = match(pics[i], pics[i - 1]);
    if (pics[i + 1]) fit.next = match(pics[i], pics[i + 1]);
    const yaw = ((i + 1 + (index - 1) * 10) * Math.PI) / 20;
    fit.rear = index === 2 ? ease(i / 6) : 0;
    const full = rig.sprite?.hairBack?.[2];
    const broad = full * (index === 1 ? 1 : 0.83),
      narrow = full * 0.63;
    fit.breadth =
      full && fit.peak
        ? clamp(
            Math.hypot(broad * Math.cos(yaw), narrow * Math.sin(yaw)) /
              fit.peak,
            0.88,
            1.1,
          )
        : 1;
  }
  return fits;
}
export function turnVertex(fit, pose, u, v, phase) {
  const h = modelHeight / (fit.bottom - fit.top);
  let x = (u - pose.center) * pose.aspect * h,
    y = (v - fit.top) * h;
  const field = phase < 0 ? fit.prev : fit.next;
  if (field) {
    const i = clamp(
      Math.round((0.5 + ((x / modelHeight) * H) / W) * columns),
      0,
      columns,
    );
    const j = clamp(Math.round((y / modelHeight) * rows), 0, rows);
    const p = 2 * (j * (columns + 1) + i);
    x += (field[p] * Math.abs(phase) * modelHeight) / H;
    y += (field[p + 1] * Math.abs(phase) * modelHeight) / H;
  }
  x *=
    1 + (fit.breadth - 1) * ease((y - 210) / 190) * (1 - ease((y - 560) / 210));
  return [x, modelSpace.crown + fitHairY(fit, x, y)];
}
export function fitHairY(fit, x, y) {
  if (!fit.tip) return y;
  const shift = clamp(fit.goal - fit.tip, -145, 90);
  const weight =
    ease((y - 230) / (fit.tip - 230)) * (1 - ease((y - fit.tip) / 370));
  return (
    y +
    shift *
      weight *
      (0.16 + 0.84 * Math.max(fit.rear ?? 0, ease((Math.abs(x) - 90) / 110)))
  );
}

export function garmentHem(image, rig) {
  const { width: w, height: h, data } = image;
  let top = h,
    foot = 0,
    hem = 0;
  for (let y = 0; y < h; y++) {
    let count = 0;
    for (let i = 0; i < w; i += 3) {
      if (data[(y * w + i) * 4 + 3] < 128) continue;
      count++;
      if (Math.abs(i - w / 2) < 4) hem = y;
    }
    if (count > 2) {
      top = Math.min(top, y);
      foot = y;
    }
  }
  const neck = rig.a.neck[1],
    start = neck - (neck - rig.sprite.head[5]) * 0.046;
  const y = start + ((hem - top) * (modelSpace.sole - start)) / (foot - top);
  return y > 700 && y < 920 ? y : undefined;
}
export function shoeFloor(image, frame) {
  const [l, t, r, b] = frame,
    { width: w, height: h, data } = image;
  for (let y = Math.floor(b * h) - 1; y > h * (t + 0.8 * (b - t)); y--) {
    let count = 0;
    for (let x = Math.ceil(l * w); x < Math.floor(r * w); x++)
      if (data[(y * w + x) * 4 + 3] >= 128) count++;
    if (count >= (r - l) * w * 0.04) return ((y + 1) / h - t) / (b - t);
  }
}
