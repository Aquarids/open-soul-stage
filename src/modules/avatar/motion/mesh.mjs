function surface(c, w, h) {
  const el =
    c.canvas.ownerDocument?.createElement("canvas") ??
    new c.canvas.constructor(w, h);
  el.width = w;
  el.height = h;
  return el;
}
export function cleanCloth(data, w, h) {
  const stride = w + 2,
    seen = new Uint8Array(data.length / 4),
    queue = new Int32Array(seen.length);
  let n = 0;
  function add(i) {
    if (i < 0 || i >= seen.length || seen[i] || data[i * 4 + 3] < 120) return;
    seen[i] = 1;
    queue[n++] = i;
  }
  for (let j = 1; j <= h * 0.35; j++)
    for (let i = 1; i <= w; i++) add(j * stride + i);
  for (let t = 0; t < n; t++) {
    const i = queue[t];
    add(i - 1);
    add(i + 1);
    add(i - stride);
    add(i + stride);
  }
  if (n < w * h * 0.1) return;
  for (let i = 0; i < seen.length; i++)
    if (
      !seen[i] &&
      !seen[i - 1] &&
      !seen[i + 1] &&
      !seen[i - stride] &&
      !seen[i + stride]
    )
      data[i * 4 + 3] = 0;
}
function material(c, atlas, sprite, cloth) {
  const [sx, sy, w, h, l, t] = sprite;
  const pad = Math.ceil(Math.max(w, h) * 0.33) + 5;
  const canvas = surface(c, w + 2 * pad, h + 2 * pad),
    ctx = canvas.getContext("2d");
  ctx.drawImage(atlas, sx, sy, w, h, 1, 1, w, h);
  const data = ctx.getImageData(0, 0, w + 2, h + 2).data;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (cloth) cleanCloth(data, w, h);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 255) continue;
    const a = data[i + 3] / 255;
    data[i] *= a;
    data[i + 1] *= a;
    data[i + 2] *= a;
  }
  const pixels = new Uint32Array(data.buffer);
  const cols = Math.max(5, Math.ceil(w / 21)),
    rows = Math.max(6, Math.ceil(h / 21));
  const vertices = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = (w * i) / cols,
        v = (h * j) / rows;
      vertices.push({ u, v, x: u, y: v });
    }
  const triangles = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const p = j * (cols + 1) + i,
        a = vertices[p],
        b = vertices[p + 1],
        d = vertices[p + cols + 1],
        e = vertices[p + cols + 2];
      triangles.push([a, b, d], [d, b, e]);
    }
  const frame = ctx.createImageData(canvas.width, canvas.height);
  const target = new Uint32Array(frame.data.buffer),
    stride = canvas.width,
    srcW = w + 2;
  function triangle(a, b, d) {
    const bx = b.x - a.x,
      by = b.y - a.y,
      dx = d.x - a.x,
      dy = d.y - a.y;
    const det = bx * dy - by * dx;
    if (det <= 0) return;
    const ux = ((b.u - a.u) * dy - (d.u - a.u) * by) / det,
      uy = ((d.u - a.u) * bx - (b.u - a.u) * dx) / det;
    const vx = ((b.v - a.v) * dy - (d.v - a.v) * by) / det,
      vy = ((d.v - a.v) * bx - (b.v - a.v) * dx) / det;
    const from = Math.max(0, Math.ceil(Math.min(a.y, b.y, d.y) - 0.5)),
      to = Math.min(canvas.height, Math.ceil(Math.max(a.y, b.y, d.y) - 0.5));
    for (let y = from; y < to; y++) {
      const line = y + 0.5;
      const p =
        a.y > line !== b.y > line
          ? a.x + (bx * (line - a.y)) / by
          : d.x + ((b.x - d.x) * (line - d.y)) / (b.y - d.y);
      const q =
        a.y > line !== d.y > line
          ? a.x + (dx * (line - a.y)) / dy
          : d.x + ((b.x - d.x) * (line - d.y)) / (b.y - d.y);
      const first = Math.max(0, Math.ceil(Math.min(p, q) - 0.5)),
        end = Math.min(stride, Math.ceil(Math.max(p, q) - 0.5));
      let u = a.u + 0.5 + ux * (first + 0.5 - a.x) + uy * (line - a.y),
        v = a.v + 0.5 + vx * (first + 0.5 - a.x) + vy * (line - a.y);
      let dest = y * stride + first;
      for (let x = first; x < end; x++, dest++, u += ux, v += vx) {
        const ix = u | 0,
          iy = v | 0,
          src = iy * srcW + ix;
        const p00 = pixels[src],
          p01 = pixels[src + 1],
          p10 = pixels[src + srcW],
          p11 = pixels[src + srcW + 1];
        if (!(p00 | p01 | p10 | p11)) continue;
        const fx = ((u - ix) * 256) | 0,
          fy = ((v - iy) * 256) | 0;
        const top = blend(p00, p01, fx),
          bottom = blend(p10, p11, fx);
        const val = blend(top, bottom, fy),
          alpha = val >>> 24;
        if (alpha === 255) target[dest] = val;
        else if (alpha > 0) {
          const k = 255 / alpha,
            j = dest * 4;
          frame.data[j] = (val & 255) * k;
          frame.data[j + 1] = ((val >>> 8) & 255) * k;
          frame.data[j + 2] = ((val >>> 16) & 255) * k;
          frame.data[j + 3] = alpha;
        }
      }
    }
  }
  const tmp = [0, 0];
  function draw(output, id, sim) {
    target.fill(0);
    for (const point of vertices) {
      sim.offset(id, l + point.u, t + point.v, tmp);
      point.x = point.u + pad + tmp[0];
      point.y = point.v + pad + tmp[1];
    }
    for (const tri of triangles) triangle(...tri);
    ctx.putImageData(frame, 0, 0);
    output.drawImage(canvas, l - pad, t - pad);
  }
  return draw;
}
function blend(a, b, t) {
  const mask = 0x00ff00ff;
  const rb = (((a & mask) * (256 - t) + (b & mask) * t) >>> 8) & mask;
  const ga =
    ((((a >>> 8) & mask) * (256 - t) + ((b >>> 8) & mask) * t) >>> 8) & mask;
  return rb | (ga << 8);
}
const surfaces = new WeakMap();
export function drawFlexible(ctx, rig, atlas, id, sim) {
  if (!sim?.parts.has(id) || !rig.sprite[id]) return false;
  let cache = surfaces.get(atlas);
  if (!cache) {
    cache = new Map();
    surfaces.set(atlas, cache);
  }
  if (!cache.has(id))
    cache.set(
      id,
      material(ctx, atlas, rig.sprite[id], id === "skirt" && !!rig.sprite.tail),
    );
  cache.get(id)(ctx, id, sim);
  return true;
}
