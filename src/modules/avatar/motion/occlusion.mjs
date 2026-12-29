export function isolateClothing(rig, read) {
  const a = rig.a,
    back = read("hairBack");
  if (!back || !a?.waist || !a.neck) return;
  const parts = ["upperL", "upperR", "foreL", "foreR", "torso"]
    .map((id) => ({ id, part: read(id) }))
    .filter((item) => item.part);
  const hist = () => new Float32Array(32 * 32 * 32);
  const hair = hist(),
    cloth = hist();
  const bin = (d, k) =>
    ((d[k] >> 3) << 10) + ((d[k + 1] >> 3) << 5) + (d[k + 2] >> 3);
  function samples(part, h, include) {
    const { data: d, width: w, height: n } = part.pixels;
    let count = 0;
    for (let j = 0; j < n; j += 2)
      for (let i = 0; i < w; i += 2) {
        const k = (j * w + i) * 4;
        if (d[k + 3] < 210 || !include(i + part.x, j + part.y)) continue;
        h[bin(d, k)]++;
        count++;
      }
    return count;
  }
  const bg = samples(back, hair, (_, y) => y > a.neck[1]);
  let fg = 0;
  for (const { part, id } of parts) {
    const side = id.at(-1),
      arm = id.startsWith("upper");
    if (id === "torso") {
      fg += samples(
        part,
        cloth,
        (x, y) =>
          Math.abs(x - a.waist[0]) < part.pixels.width * 0.26 && y > a.neck[1],
      );
      continue;
    }
    const p = a["elbow" + side],
      q = a[(arm ? "shoulder" : "wrist") + side];
    if (!p || !q) return;
    const dx = q[0] - p[0],
      dy = q[1] - p[1],
      n = dx * dx + dy * dy;
    fg += samples(part, cloth, (x, y) => {
      const t = ((x - p[0]) * dx + (y - p[1]) * dy) / n;
      return (
        t > 0.05 &&
        t < 0.95 &&
        Math.abs((x - p[0]) * dy - (y - p[1]) * dx) < n * 0.1
      );
    });
  }
  if (bg < 200 || fg < 100) return;
  const score = hist();
  for (let b = 0; b < score.length; b++) {
    let h = 0,
      f = 0;
    for (let r = -1; r <= 1; r++)
      for (let g = -1; g <= 1; g++)
        for (let k = -1; k <= 1; k++) {
          const i = b + r * 1024 + g * 32 + k;
          if (
            i < 0 ||
            i >= score.length ||
            Math.abs((b & 31) - (i & 31)) > 1 ||
            Math.abs(((b >> 5) & 31) - ((i >> 5) & 31)) > 1
          )
            continue;
          const weight = i === b ? 6 : 1;
          h += hair[i] * weight;
          f += cloth[i] * weight;
        }
    score[b] = h / bg / (h / bg + f / fg + 0.0003);
  }
  let overlap = 0;
  for (let i = 0; i < score.length; i++)
    overlap += Math.min(hair[i] / bg, cloth[i] / fg);
  if (overlap > 0.36) return;
  for (const { id, part } of parts) {
    const { data: d, width: w, height: h } = part.pixels,
      n = w * h;
    const seen = new Uint8Array(n),
      queue = new Int32Array(n);
    let count = 0,
      solid = 0;
    const center = a.waist[0];
    const protectedPixel = (p) =>
      id === "torso" &&
      (Math.abs((p % w) + part.x - center) < w * 0.25 ||
        Math.floor(p / w) + part.y <
          a.neck[1] + (a.waist[1] - a.neck[1]) * 0.36);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const p = j * w + i,
          x = i + part.x,
          y = j + part.y;
        if (d[4 * p + 3] < 32) continue;
        solid++;
        if (protectedPixel(p)) continue;
        if (score[bin(d, 4 * p)] < 0.8) continue;
        const u = Math.round(x - back.x),
          v = Math.round(y - back.y),
          B = back.pixels;
        if (
          u < 0 ||
          v < 0 ||
          u >= B.width ||
          v >= B.height ||
          B.data[4 * (v * B.width + u) + 3] < 80
        )
          continue;
        if (
          !i ||
          !j ||
          i === w - 1 ||
          j === h - 1 ||
          [p - 1, p + 1, p - w, p + w].some((k) => d[k * 4 + 3] < 32)
        ) {
          seen[p] = 1;
          queue[count++] = p;
        }
      }
    for (let j = 0; j < count; j++) {
      const p = queue[j];
      for (const k of [p - 1, p + 1, p - w, p + w]) {
        if (
          k < 0 ||
          k >= n ||
          seen[k] ||
          Math.abs((k % w) - (p % w)) > 1 ||
          d[4 * k + 3] < 32
        )
          continue;
        if (protectedPixel(k)) continue;
        if (score[bin(d, 4 * k)] < 0.55) continue;
        seen[k] = 1;
        queue[count++] = k;
      }
    }
    if (count < solid * 0.002 || count > solid * 0.48) continue;
    for (let j = 0; j < count; j++) d[4 * queue[j] + 3] = 0;
    if (id !== "torso") {
      for (let p = 0; p < n; p++) {
        if (seen[p] || d[p * 4 + 3] < 32) continue;
        let size = 1,
          touched = false,
          likelyHair = 0;
        queue[0] = p;
        seen[p] = 2;
        for (let j = 0; j < size; j++) {
          const k = queue[j];
          if (score[bin(d, 4 * k)] > 0.55) likelyHair++;
          for (const v of [k - 1, k + 1, k - w, k + w]) {
            if (v < 0 || v >= n || Math.abs((v % w) - (k % w)) > 1) continue;
            if (seen[v] === 1) touched = true;
            if (seen[v] || d[v * 4 + 3] < 32) continue;
            queue[size++] = v;
            seen[v] = 2;
          }
        }
        if ((touched || likelyHair > size * 0.5) && size < solid * 0.04)
          for (let i = 0; i < size; i++) d[4 * queue[i] + 3] = 0;
      }
    }
    part.commit();
  }
}
