export function framesFromAlpha({ width: w, height: h, data }) {
  const occupied = (x, y) => data[(y * w + x) * 4 + 3] > 90;
  const split = (n, extent, test, parts) => {
    const edges = [0];
    for (let i = 1; i < parts; i++) {
      const mid = Math.round((n * i) / parts);
      let best = -1,
        cost = Infinity;
      for (
        let a = Math.floor(mid - (n / parts) * 0.28);
        a <= mid + (n / parts) * 0.28;
        a++
      ) {
        let count = 0;
        for (let b = 0; b < extent; b++) if (test(a, b)) count++;
        const score = count * 1000 + Math.abs(a - mid);
        if (score < cost) {
          cost = score;
          best = a;
        }
      }
      if (cost >= 1000) throw Error("侧身原画没有独立间隔");
      edges.push(best);
    }
    return [...edges, n];
  };
  const rows = split(h, w, (y, x) => occupied(x, y), 3),
    result = [];
  for (let i = 0; i < 3; i++) {
    const cols = split(
      w,
      rows[i + 1] - rows[i],
      (x, y) => occupied(x, y + rows[i]),
      2,
    );
    for (let j = 0; j < 2; j++) {
      let l = w,
        r = 0,
        t = h,
        b = 0;
      for (let y = rows[i]; y < rows[i + 1]; y++)
        for (let x = cols[j]; x < cols[j + 1]; x++) {
          if (occupied(x, y)) {
            l = Math.min(l, x);
            r = Math.max(r, x);
            t = Math.min(t, y);
            b = Math.max(b, y);
          }
        }
      if (b - t < h * 0.17 || r - l < w * 0.06) throw Error("侧身原画缺少姿态");
      let sum = 0,
        count = 0;
      for (let y = Math.floor(t + 0.45 * (b - t)); y < t + 0.63 * (b - t); y++)
        for (let x = l; x <= r; x++)
          if (occupied(x, y)) {
            sum += x;
            count++;
          }
      if (!count) throw Error("侧身原画缺少躯干");
      result.push({ l, r, t, b, center: sum / count });
    }
  }
  return result;
}
