export function boxesFromAlpha(
  data,
  cols,
  rows,
  person = false,
  w = 768,
  h = 512,
  cuts,
) {
  const at = (x, y) => data[4 * (y * w + x) + 3] > 95;
  function edges(n, cross, num, occupied, override) {
    if (cuts && (!Array.isArray(override) || override.length !== num - 1))
      throw Error("分隔线数量不正确");
    const points = [0];
    for (let i = 1; i < num; i++) {
      let best = Infinity,
        cut = 0;
      for (
        let x = Math.floor((n * (i - 0.26)) / num);
        x <= (n * (i + 0.26)) / num;
        x++
      ) {
        let hits = 0;
        for (let y = 0; y < cross; y++) if (occupied(x, y)) hits++;
        const cost = hits * 1000 + Math.abs(x - (i * n) / num);
        if (cost < best) {
          best = cost;
          cut = x;
        }
      }
      if (override) {
        cut = override[i - 1];
        if (
          !Number.isInteger(cut) ||
          Math.abs(cut - (i * n) / num) > (n * 0.43) / num
        )
          throw Error("分隔线超出网格");
        best = 0;
        for (let j = 0; j < cross; j++) if (occupied(cut, j)) best += 1000;
      }
      if (best >= 1000 * Math.max(2, cross * 0.022))
        throw Error("原画重叠，无法独立定位");
      points.push(cut);
    }
    return [...points, n];
  }
  const ys = edges(h, w, rows, (y, x) => at(x, y), cuts?.y),
    result = [];
  for (let i = 0; i < rows; i++) {
    const xs = edges(
      w,
      ys[i + 1] - ys[i],
      cols,
      (x, y) => at(x, y + ys[i]),
      cuts?.x,
    );
    for (let j = 0; j < cols; j++) {
      let l = w,
        t = h,
        r = -1,
        b = -1,
        sum = 0,
        count = 0;
      for (let y = ys[i]; y < ys[i + 1]; y++)
        for (let x = xs[j]; x < xs[j + 1]; x++)
          if (at(x, y)) {
            l = Math.min(l, x);
            r = Math.max(r, x);
            t = Math.min(t, y);
            b = Math.max(b, y);
          }
      if (
        b - t < ((person ? 0.47 : 0.14) * h) / rows ||
        r - l < (0.08 * w) / cols
      )
        throw Error("原画缺少独立部件");
      for (let y = Math.floor(t + (b - t) * 0.45); y < t + (b - t) * 0.58; y++)
        for (let x = l; x <= r; x++)
          if (at(x, y)) {
            sum += x;
            count++;
          }
      if (person && !count) throw Error("缺少躯干");
      result.push([
        Math.max(l - 2, xs[j]) / w,
        Math.max(t - 2, ys[i]) / h,
        Math.min(r + 3, xs[j + 1]) / w,
        Math.min(b + 3, ys[i + 1]) / h,
        (count ? sum / count : (l + r) / 2) / w,
        b / h,
      ]);
    }
  }
  return result;
}
