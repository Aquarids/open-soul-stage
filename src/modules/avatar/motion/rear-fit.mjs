const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function spans(image, y, l = 0, r = image.width) {
  const { width, height, data } = image;
  if (y < 0 || y >= height) return [];
  const runs = [];
  let a;
  for (let x = Math.round(l); x <= Math.round(r); x++) {
    if (x < Math.round(r) && data[(Math.floor(y) * width + x) * 4 + 3] > 96) {
      a ??= x;
    } else if (a !== undefined) {
      if (x - a > width * 0.003) runs.push([a, x]);
      a = undefined;
    }
  }
  return runs;
}
const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
export function rearFit(front, rear, frames, rig) {
  const [l, t, r, b, , foot] = frames[2];
  let top = 0,
    end = front.height - 1;
  while (top < end && !spans(front, top).length) top++;
  while (end > top && !spans(front, end).length) end--;
  if (end - top < front.height * 0.65 || !(foot > t)) return;
  const neck = rig.a.neck[1],
    high = neck - (neck - rig.sprite.head[5]) * 0.046;
  const scale = (1480 - high) / (end - top),
    backScale = 754 / ((b - t) * rear.height);
  const samples = [];
  for (const [lo, hi] of [
    [0.15, 0.29],
    [0.32, 0.46],
    [0.48, 0.61],
    [0.65, 0.77],
    [0.89, 0.96],
  ]) {
    const widths = [],
      centres = [];
    for (let i = 0; i < 13; i++) {
      const v = lo + ((hi - lo) * i) / 12;
      const y = 726 + (754 * v * (b - t)) / (foot - t);
      const pair = spans(front, top + (y - high) / scale);
      const leg = spans(
        rear,
        (t + (b - t) * v) * rear.height,
        l * rear.width,
        r * rear.width,
      );
      if (pair.length !== 2 || leg.length !== 1) continue;
      const [[a, b1], [c, d]] = pair;
      if (
        b1 > front.width / 2 ||
        c < front.width / 2 ||
        Math.max(b1 - a, d - c) > 1.35 * Math.min(b1 - a, d - c)
      )
        continue;
      const width = (b1 - a + d - c) * 0.5 * scale;
      const native = (leg[0][1] - leg[0][0]) * backScale;
      if (native < 20 || width < 20) continue;
      widths.push(width / native);
      centres.push(((c + d - a - b1) * scale) / 4);
    }
    if (widths.length >= 6)
      samples.push({
        v: (lo + hi) / 2,
        width: clamp(median(widths), 0.65, 1.12),
        center: clamp(median(centres), 54, 112),
      });
  }
  return samples.length >= 3 ? samples : undefined;
}
export function legSection(samples, v) {
  const i = samples.findIndex((s) => s.v >= v);
  if (i < 0) return samples.at(-1);
  if (!i) return samples[0];
  const a = samples[i - 1],
    b = samples[i],
    k = (v - a.v) / (b.v - a.v),
    f = k * k * (3 - 2 * k);
  return {
    width: a.width + (b.width - a.width) * f,
    center: a.center + (b.center - a.center) * f,
  };
}
