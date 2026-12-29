import { isolateClothing } from "./occlusion.mjs";
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
function section(part, pivot, to) {
  const dx = to[0] - pivot[0],
    dy = to[1] - pivot[1],
    len = Math.hypot(dx, dy),
    x = dx / len,
    y = dy / len;
  const { data, width: w, height: h } = part.pixels;
  function measure(d) {
    let a = 0,
      b = 0;
    const solid = (u) => {
      const i = Math.round(pivot[0] + d * x - u * y - part.x),
        j = Math.round(pivot[1] + d * y + u * x - part.y);
      return (
        i >= 0 && j >= 0 && i < w && j < h && data[4 * (j * w + i) + 3] > 95
      );
    };
    if (!solid(0)) return null;
    while (a > -len * 0.39 && solid(a - 1)) a--;
    while (b < len * 0.39 && solid(b + 1)) b++;
    return { center: (a + b) / 2, r: (b - a + 1) / 2 };
  }
  return { measure, x, y, len };
}
function socket(part, pivot, axis, r, target, offset) {
  const { data, width: w, height: h } = part.pixels;
  const source = data.slice();
  const { x, y } = axis;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const dx = i + part.x - pivot[0],
        dy = j + part.y - pivot[1],
        d = x * dx + y * dy,
        u = x * dy - y * dx;
      const weight = 1 - smooth((d - target * 0.45) / (target * 2.4));
      if (!weight) continue;
      const shift = weight * (offset + u * (r / target - 1));
      const xx = i - shift * y,
        yy = j + shift * x;
      const left = Math.floor(xx),
        top = Math.floor(yy);
      let alpha = 0,
        red = 0,
        green = 0,
        blue = 0;
      for (let v = top; v <= top + 1; v++)
        for (let k = left; k <= left + 1; k++) {
          if (v < 0 || v >= h || k < 0 || k >= w) continue;
          const index = 4 * (v * w + k),
            a =
              source[index + 3] *
              (1 - Math.abs(xx - k)) *
              (1 - Math.abs(yy - v));
          alpha += a;
          red += a * source[index];
          green += a * source[index + 1];
          blue += a * source[index + 2];
        }
      const p = 4 * (j * w + i);
      if (alpha) {
        data[p] = red / alpha;
        data[p + 1] = green / alpha;
        data[p + 2] = blue / alpha;
      }
      data[p + 3] =
        alpha * (d < 0 ? clamp(target + 0.5 - Math.hypot(dx, dy)) : 1);
    }
  part.commit();
}
function pruneSleeve(part, a) {
  const { data, width: w, height: h } = part.pixels;
  const mid = Math.round(a.waist[0] - part.x);
  if (mid <= 0 || mid >= w) return;
  let changed = false;
  for (const side of ["L", "R"]) {
    const s = side === "L" ? -1 : 1,
      shoulder = a["shoulder" + side],
      elbow = a["elbow" + side];
    const first = Math.max(0, Math.round(shoulder[1] - part.y)),
      last = Math.min(h - 1, Math.round(elbow[1] - part.y));
    let inner;
    for (let j = last; j >= first; j--) {
      const filled = (i) => data[4 * (j * w + i) + 3] > 50;
      let i = mid;
      if (!filled(i)) continue;
      while (i >= 0 && i < w && filled(i)) i += s;
      let outer = i;
      while (outer >= 0 && outer < w && !filled(outer)) outer += s;
      if (
        outer >= 0 &&
        outer < w &&
        Math.abs(i - mid) > w * 0.23 &&
        Math.abs(outer - mid) > w * 0.31
      ) {
        inner = i;
        for (let k = outer; k >= 0 && k < w; k += s)
          data[4 * (j * w + k) + 3] = 0;
        changed = true;
      } else if (inner != null && s * (i - inner) > 1) {
        inner += s;
        for (let k = inner; k >= 0 && k < w; k += s)
          data[4 * (j * w + k) + 3] = 0;
      } else inner = undefined;
    }
  }
  if (changed) part.commit();
}
export function alignArms(a, read) {
  for (const side of ["L", "R"]) {
    const el = a["elbow" + side],
      sh = a["shoulder" + side],
      wr = a["wrist" + side];
    const upper = read("upper" + side),
      fore = read("fore" + side),
      cap = read("elbowCap" + side);
    if (!upper || !fore || !el || !sh || !wr) continue;
    const top = section(upper, el, sh),
      bottom = section(fore, el, wr);
    const u = top.measure(top.len * 0.14),
      f = bottom.measure(bottom.len * 0.09),
      near = top.measure(top.len * 0.045);
    if (!u || !f || !near || u.r < 8 || f.r / u.r < 1.13 || f.r / u.r > 1.8)
      continue;
    const radius = u.r * 1.04;
    socket(upper, el, top, near.r, radius, near.center);
    socket(fore, el, bottom, f.r, radius, f.center);
    if (cap) {
      const { data, width: w, height: h } = cap.pixels;
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++)
          data[4 * (j * w + i) + 3] *= clamp(
            radius - 0.5 - Math.hypot(i + cap.x - el[0], j + cap.y - el[1]),
          );
      cap.commit();
    }
  }
  const torso = read("torso");
  if (torso && a.shoulderL && a.shoulderR && a.elbowL && a.elbowR)
    pruneSleeve(torso, a);
}
export function alignAtlas(ctx, rig) {
  const adjusted = [];
  if (rig.armFit || !rig.sprite?.torso) return adjusted;
  const read = (id) => {
    if (!rig.sprite[id]) return;
    const [u, v, w, h, x, y] = rig.sprite[id];
    const pixels = ctx.getImageData(u, v, w, h);
    return {
      x,
      y,
      pixels,
      commit() {
        ctx.putImageData(pixels, u, v);
        adjusted.push(id);
      },
    };
  };
  if (!rig.clothingSeparated) isolateClothing(rig, read);
  alignArms(rig.a, read);
  return [...new Set(adjusted)];
}
