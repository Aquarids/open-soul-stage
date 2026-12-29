const clamp = (x) => Math.max(0, Math.min(1, x));
const weight = (y) => Math.min(clamp(y / 0.28), clamp((1 - y) / 0.41));
function signature({ data, width, height }, q) {
  return Array.from({ length: 251 }, (_, i) => {
    const y = Math.round(q.top + (q.h * i) / 250);
    const v = [];
    for (let band = -1; band <= 1; band++) {
      const rgb = [0, 0, 0];
      let n = 0;
      for (let j = -10; j <= 10; j++) {
        const x = Math.round(q.center + ((band * 21 + j) * q.h) / 240);
        if (x < 0 || x >= width || y < 0 || y >= height) continue;
        const p = 4 * (width * y + x);
        if (data[p + 3] < 120) continue;
        for (let k = 0; k < 3; k++) rgb[k] += data[p + k];
        n++;
      }
      v.push(...rgb.map((c) => c / Math.max(n, 1)), n * 6);
    }
    return v;
  });
}
function fit(a, b) {
  let best = Infinity,
    delta = 0;
  for (let d = -20; d <= 25; d++) {
    let cost = Math.abs(d) * 240;
    for (let i = 23; i < 232; i++) {
      const line = b[Math.round(i + d * weight(i / 250))];
      for (let j = 0; j < line.length; j++)
        cost +=
          Math.min(80, Math.abs(a[i][j] - line[j])) * (j >= 4 && j < 8 ? 2 : 1);
    }
    if (cost < best) {
      best = cost;
      delta = d;
    }
  }
  return delta / 250;
}
export function align(ctx, image, frames, targets, poses) {
  const { width: w, height: h, data } = image;
  const offsets = targets.map(({ image: ref, q }, i) =>
    fit(signature(ref, q), signature(image, poses[i ? 11 : 0])),
  );
  if (offsets.every((d) => Math.abs(d) < 0.012)) return false;
  const dst = ctx.createImageData(w, h);
  dst.data.set(data);
  frames.forEach(([l, , r], i) => {
    const q = poses[i],
      d = offsets[0] + ((offsets[1] - offsets[0]) * i) / 11;
    for (let y = q.top + 1; y < q.foot; y++) {
      const row = y + d * q.h * weight((y - q.top) / q.h),
        f = row - Math.floor(row);
      for (let x = Math.round(l * w); x < Math.round(r * w); x++) {
        const p = 4 * (y * w + x),
          s = 4 * (Math.floor(row) * w + x);
        const a = (1 - f) * data[s + 3],
          z = f * data[s + 4 * w + 3];
        dst.data[p + 3] = a + z;
        for (let k = 0; k < 3; k++)
          dst.data[p + k] =
            (a * data[s + k] + z * data[s + 4 * w + k]) / (a + z || 1);
      }
    }
  });
  ctx.putImageData(dst, 0, 0);
  return true;
}
