export function measureBrows(ctx, a) {
  const span = a.eyeR[0] - a.eyeL[0];
  const results = [];
  for (const [eye, s] of [
    [a.eyeL, 1],
    [a.eyeR, -1],
  ]) {
    const [x, y] = eye,
      ox = Math.floor(x - span * 0.49),
      oy = Math.floor(y - span * 0.94);
    const w = Math.ceil(span * 0.98),
      h = Math.ceil(span * 1.24);
    const im = ctx.getImageData(ox, oy, w, h),
      src = im.data;
    const brightness = (i, j) => {
      const k = (j * w + i) * 4;
      return 0.3 * src[k] + 0.55 * src[k + 1] + 0.15 * src[k + 2];
    };
    const points = [];
    for (let i = 0; i < w; i++) {
      const u = (s * (ox + i - x)) / span;
      if (Math.abs(u) > 0.34) continue;
      let best = 45,
        v;
      for (let j = 4; j < h - 4; j++) {
        const dy = (oy + j - y) / span;
        if (dy < -0.65 || dy > -0.325) continue;
        const d = Math.max(2, Math.round(span * 0.04));
        const contrast =
          Math.min(brightness(i, j - d), brightness(i, j + d)) -
          brightness(i, j);
        if (contrast > best) {
          best = contrast;
          v = dy;
        }
      }
      if (v !== undefined) points.push([u, v]);
    }
    let support = 0,
      slope = 0,
      base = 0;
    for (const [u, v] of points)
      for (let m = 0.05; m <= 0.65; m += 0.025) {
        const b = v - m * u,
          n = points.filter(
            ([i, j]) => Math.abs(j - (m * i + b)) < 0.023,
          ).length;
        if (n > support) {
          support = n;
          slope = m;
          base = b;
        }
      }
    if (support < span * 0.13 || slope < 0.2) continue;
    results.push({ slope, base, support });
  }
  return results;
}
