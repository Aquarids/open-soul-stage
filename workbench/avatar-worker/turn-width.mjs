const levels = [0.135, 0.3, 0.495, 0.82];
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
export function contours(rows, top, h) {
  return levels.map((v, i) => {
    const band = rows.filter((s) => Math.abs((s.y - top) / h - v) < 0.024);
    if (!band.length) throw Error("转身缺少轮廓");
    const left = median(band.map((s) => s.a)),
      right = median(band.map((s) => s.z));
    return {
      left,
      right,
      width: median(band.map((s) => (i === 2 ? s.count : s.z - s.a + 1))) / h,
      y: top + h * v,
    };
  });
}
export function widthPlan(samples) {
  const scales = samples.map(() => []);
  for (let k = 0; k < levels.length; k++) {
    const w = samples.map((s) => s.contours[k].width);
    const end = w.length - 1;
    let target = w.map((v, i) => {
      const u = i / end,
        s = Math.sin(u * Math.PI * 0.5) ** 2;
      const projected = Math.sqrt(w[0] ** 2 * (1 - s) + w[end] ** 2 * s);
      return projected + (v - projected) * Math.sin(Math.PI * u) ** 2 * 0.65;
    });
    for (let pass = 0; pass < 3; pass++)
      target = target.map((v, i) =>
        i && i < end ? (target[i - 1] + 2 * v + target[i + 1]) / 4 : v,
      );
    w.forEach((v, i) =>
      scales[i].push(clamp(target[i] / v, k === 3 ? 0.84 : 0.69, 1.18)),
    );
  }
  return scales.slice(1, -1);
}
export function checkWidths(samples) {
  const faults = [];
  for (let i = 1; i < samples.length; i++) {
    const edge = i === 1 || i === samples.length - 1;
    samples[i].contours.forEach(({ width }, k) => {
      const last = samples[i - 1].contours[k].width;
      const tolerance = edge
        ? [0.065, 0.095, 0.16, 0.18]
        : [0.1, 0.19, 0.24, 0.26];
      if (
        Math.abs(width - last) >
        Math.max([0.009, 0.019, 0.036, 0.045][k], tolerance[k] * last)
      )
        faults.push(
          i +
            "→" +
            (i + 1) +
            "格" +
            ["头部", "肩部外轮廓", "腰部实宽", "小腿外轮廓"][k] +
            "变化" +
            Math.round((width / last - 1) * 100) +
            "%",
        );
    });
  }
  return faults;
}
export function bakeWidths(ctx, image, frames, poses, ends) {
  const { width: w, height: h, data } = image;
  const plan = widthPlan([ends[0], ...poses, ends[1]]);
  const dest = ctx.createImageData(w, h);
  frames.forEach(([l, t, r, b], i) => {
    const q = poses[i],
      scales = plan[i];
    const left = Math.round(l * w),
      right = Math.round(r * w);
    const prev = i % 3 ? Math.round(((l + frames[i - 1][2]) * w) / 2) : 0;
    const next = i % 3 === 2 ? w : Math.round(((r + frames[i + 1][0]) * w) / 2);
    for (let y = Math.round(t * h); y < Math.round(b * h); y++) {
      const v = (y - q.top) / q.h;
      let j = 0;
      while (j < levels.length - 2 && v > levels[j + 1]) j++;
      const u = clamp((v - levels[j]) / (levels[j + 1] - levels[j]), 0, 1);
      const scale =
        scales[j] + (scales[j + 1] - scales[j]) * u * u * (3 - 2 * u);
      const pivot =
        q.center + (q.pivot - q.center) * clamp((v - 0.36) / 0.4, 0, 1);
      const s = Math.min(
        scale,
        1 + (left - prev) / Math.max(1, pivot - left),
        1 + (next - right) / Math.max(1, right - pivot),
      );
      for (let x = prev; x < next; x++) {
        const src = pivot + (x - pivot) / s,
          lo = Math.floor(src);
        if (lo < left || lo + 1 >= right) continue;
        const p = 4 * (w * y + x),
          a = 4 * (w * y + lo),
          f = src - lo;
        const m = data[a + 3] * (1 - f),
          n = data[a + 7] * f;
        dest.data[p + 3] = m + n;
        if (m + n)
          for (let k = 0; k < 3; k++)
            dest.data[p + k] =
              (m * data[a + k] + n * data[a + 4 + k]) / (m + n);
      }
    }
  });
  ctx.putImageData(dest, 0, 0);
}
