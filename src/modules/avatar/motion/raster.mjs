export function paintMesh(
  out,
  width,
  height,
  source,
  sw,
  sh,
  mesh,
  cx,
  ground,
  scale,
) {
  const { indices, vertices, uv } = mesh;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 2,
      b = indices[i + 1] * 2,
      c = indices[i + 2] * 2;
    const x = (j) => cx + vertices[j] * 1024 * scale,
      y = (j) => ground - (712 + vertices[j + 1] * 1024) * scale;
    const ax = x(a),
      ay = y(a),
      bx = x(b),
      by = y(b),
      dx = x(c),
      dy = y(c);
    const det = (bx - ax) * (dy - ay) - (dx - ax) * (by - ay);
    if (Math.abs(det) < 1e-6) continue;
    for (
      let j = Math.max(0, Math.ceil(Math.min(ay, by, dy)));
      j <= Math.min(height - 1, Math.max(ay, by, dy));
      j++
    )
      for (
        let k = Math.max(0, Math.ceil(Math.min(ax, bx, dx)));
        k <= Math.min(width - 1, Math.max(ax, bx, dx));
        k++
      ) {
        const u = ((k - ax) * (dy - ay) - (j - ay) * (dx - ax)) / det,
          v = ((j - ay) * (bx - ax) - (k - ax) * (by - ay)) / det,
          w = 1 - u - v;
        if (Math.min(u, v, w) < -1e-6) continue;
        const p =
            4 *
            (Math.floor(
              (1 - uv[a + 1] * w - uv[b + 1] * u - uv[c + 1] * v) * sh,
            ) *
              sw +
              Math.floor((uv[a] * w + uv[b] * u + uv[c] * v) * sw)),
          q = (j * width + k) * 4;
        const alpha = source[p + 3] / 255;
        if (!alpha) continue;
        const prior = (out[q + 3] / 255) * (1 - alpha),
          opacity = prior + alpha;
        out[q + 3] = Math.round(opacity * 255);
        for (let l = 0; l < 3; l++)
          out[q + l] = Math.round(
            (out[q + l] * prior + source[p + l] * alpha) / opacity,
          );
      }
  }
}
