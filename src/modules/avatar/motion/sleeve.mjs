export function followSleeve(
  arm,
  lining,
  cloth,
  rows,
  cols,
  end,
  cuff,
  rotation = 0,
  anchor,
) {
  const dst = cloth.vertices,
    src = arm.vertices;
  const freedom = cuff.long ? 1.25 : 3.4;
  const swing = Math.sin(rotation) * freedom;
  for (let j = 0; j <= rows; j++) {
    const y = (j * end) / rows;
    const v = Math.min(1, y / Math.max(1, cuff.line));
    const loose = v * v;
    for (let i = 0; i <= cols; i++) {
      const k = 2 * (j * (cols + 1) + i);
      const across = i / cols - 0.5;
      const displacement = swing * loose * across * 2;
      dst[k] = src[k] + displacement / 1024;
      dst[k + 1] =
        src[k + 1] - (Math.abs(swing) * loose * Math.abs(across)) / 1024;
      if (anchor && y < 148 && across < 0.24) {
        const inner = Math.min(1, (0.24 - across) / 0.62);
        const falloff = Math.min(1, Math.max(0, (y - 32) / 116));
        const weight =
          inner *
          inner *
          (3 - 2 * inner) *
          (1 - falloff * falloff * (3 - 2 * falloff));
        const dx = across * 126 * anchor.sign,
          dy = y - 48;
        const cos = Math.cos(anchor.lean),
          sin = Math.sin(anchor.lean);
        const x = (anchor.point[0] + dx * cos - dy * sin - 512) / 1024;
        const v = (768 - anchor.point[1] - dy * cos - dx * sin) / 1024;
        dst[k] += weight * (x - dst[k]);
        dst[k + 1] += weight * (v - dst[k + 1]);
      }
      if (anchor && cuff.start < 20 && y < 156) {
        const fall = Math.max(0, 1 - y / 156);
        const outer = Math.max(0, Math.min(1, across + 0.5));
        const drop = (48 - cuff.start) * fall * fall * outer;
        dst[k] -= (anchor.sign * drop * 0.5) / 1024;
        dst[k + 1] -= drop / 1024;
      }
    }
  }
  lining.vertices.set(dst);
}
