import type { World } from "./environment";
type C = CanvasRenderingContext2D;
type View = {
  w: number;
  h: number;
  iw: number;
  ih: number;
  x: number;
  y: number;
};
const tau = Math.PI * 2;
const seed = (i: number) => {
  const x = Math.sin(i * 212.13 + 3) * 4343.31;
  return x - Math.floor(x);
};
function glow(c: C, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(180,209,255,0)");
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}
function moon(
  c: C,
  x: number,
  y: number,
  r: number,
  phase: number,
  lit: number,
) {
  glow(c, x, y, r * 3.6, "rgba(214,230,255," + 0.42 * lit + ")");
  c.save();
  c.translate(x, y);
  c.scale(phase > 0.5 ? -1 : 1, 1);
  c.beginPath();
  c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
  for (let i = 0; i <= 48; i++) {
    const a = (Math.PI * i) / 48;
    c.lineTo(r * (1 - 2 * lit) * Math.sin(a), r * Math.cos(a));
  }
  c.closePath();
  c.clip();
  const g = c.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, "#fffef3");
  g.addColorStop(1, "#e5ebff");
  c.fillStyle = g;
  c.fillRect(-r, -r, r * 2, r * 2);
  for (let i = 0; i < 27; i++)
    glow(
      c,
      (seed(i) - 0.5) * r * 2,
      (seed(i + 50) - 0.5) * r * 2,
      r * (0.08 + 0.38 * seed(i + 22)),
      "#879ec22a",
    );
  c.restore();
}
function leaf(c: C, size: number, color: string, angle: number) {
  c.save();
  c.rotate(angle);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(size * 0.4, -size * 0.49, size, 0);
  c.quadraticCurveTo(size * 0.42, size * 0.39, 0, 0);
  c.fill();
  c.restore();
}
function branch(
  c: C,
  len: number,
  level: number,
  id: number,
  t: number,
  wind: number,
  season: string,
) {
  c.save();
  c.rotate(Math.sin(t * 1.45 - level * 0.45 + id * 0.02) * wind * 0.045);
  c.lineWidth = Math.max(0.55, len * 0.037);
  c.strokeStyle = "#342337";
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(len * 0.47, len * 0.13, len, 0);
  c.stroke();
  c.translate(len, 0);
  if (level > 0)
    for (const sign of [-1, 1]) {
      c.save();
      c.rotate(sign * (0.3 + seed(id + sign) * 0.49));
      branch(c, len * 0.72, level - 1, id * 2 + sign, t, wind, season);
      c.restore();
    }
  else if (season !== "winter") {
    const colors =
      season === "autumn"
        ? ["#ac5324", "#dd862d", "#ebac45"]
        : season === "spring"
          ? ["#eca7c1", "#ffdfed", "#d893ac"]
          : ["#395437", "#587039", "#7b9041"];
    for (let i = 0; i < 6; i++)
      leaf(
        c,
        len * (0.65 + seed(id + i)),
        colors[i % 3],
        i * 1.02 + 0.15 * Math.sin(t * 2 + id + i),
      );
  }
  c.restore();
}
export function paintNature(
  c: C,
  v: View,
  world: World,
  t: number,
  day: number,
  reduced: boolean,
) {
  const n = world.nature,
    regions = world.place.layers;
  if (!n || !regions) return;
  if (reduced) t = 0;
  const { x, y, iw, ih, w, h } = v;
  const wind =
    n.wind * (1 + 0.22 * Math.sin(t * 1.2) + 0.12 * Math.cos(t * 2.2));
  let mx: number | undefined;
  const boxes = regions.sky
    .map(([l, a, r, b]) => [
      Math.max(0, x + l * iw),
      Math.max(0, y + a * ih),
      Math.min(w, x + r * iw),
      Math.min(h, y + b * ih),
    ])
    .filter(([l, a, r, b]) => r - l > 12 && b - a > 12)
    .sort((a, b) => {
      const score = ([l, top, r, bottom]: number[]) =>
        Math.min(r - l, bottom - top) *
        (1 + Math.min(0.7, (Math.abs(l + r - w) / w) * 2));
      return score(b) - score(a);
    });
  if (
    day < 0.65 &&
    boxes.length &&
    ["clear", "cloudy"].includes(world.weather)
  ) {
    c.save();
    if (world.place.indoor) {
      c.beginPath();
      for (const [l, a, r, b] of world.place.windows)
        c.rect(x + iw * l, y + ih * a, iw * (r - l), ih * (b - a));
      c.clip();
    }
    c.globalAlpha = (1 - day) * (world.weather === "clear" ? 1 : 0.38);
    for (const [l, a, r, b] of boxes) {
      for (let i = 0; i < Math.min(76, ((r - l) * (b - a)) / 850); i++) {
        c.fillStyle =
          "rgba(232,241,255," + (0.55 + 0.29 * Math.sin(t * 0.7 + i)) + ")";
        c.beginPath();
        c.arc(
          l + seed(i) * (r - l),
          a + seed(i + 103) * (b - a),
          0.35 + seed(i + 317) * 0.8,
          0,
          tau,
        );
        c.fill();
      }
    }
    const [l, a, r, b] = boxes[0],
      radius = Math.min(ih * 0.038, (r - l) * 0.22, (b - a) * 0.29);
    if (n.moonVisible && radius >= 5) {
      const px = l + (r - l) * 0.56,
        py = Math.min(
          b - radius - 1,
          Math.max(72 + radius, a + (b - a) * 0.48),
        );
      mx = px;
      moon(c, px, py, radius, n.phase, n.lit);
    }
    c.restore();
  }
  if (regions.water.length) {
    const pts = regions.water.map(([u, v]) => [x + iw * u, y + ih * v]);
    const top = Math.min(...pts.map((p) => p[1])),
      bottom = Math.max(...pts.map((p) => p[1]));
    c.save();
    c.beginPath();
    pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.closePath();
    c.clip();
    for (let i = 0; i < 360; i++) {
      const depth = seed(i + 122),
        py = top + depth * (bottom - top);
      const wave = Math.sin(i * 7 + t * (1.2 + seed(i))) * wind;
      const reflection = mx !== undefined && i % 3 === 0;
      const px = reflection
        ? mx! + (seed(i + 18) - 0.5) * iw * (0.02 + 0.12 * depth) + wave * 8
        : x + iw * seed(i + 16) + wave * 6;
      const a =
        (0.6 + 0.39 * Math.sin(i + t * 2.2)) *
        (reflection ? 0.75 * n.lit : 0.32);
      c.fillStyle = "rgba(212,237,255," + a + ")";
      c.beginPath();
      c.ellipse(
        px,
        py + wave,
        (1 + seed(i) * 9) * (0.4 + depth),
        0.4 + 0.5 * depth,
        0,
        0,
        tau,
      );
      c.fill();
    }
    if (world.weather === "rain" && !reduced) {
      for (let i = 0; i < 96; i++) {
        const f = (t * 0.93 + seed(i)) % 1;
        c.strokeStyle = "rgba(202,226,255," + 0.47 * (1 - f) + ")";
        c.lineWidth = 0.8;
        c.beginPath();
        c.ellipse(
          x + iw * seed(i + 37),
          top + seed(i + 20) * (bottom - top),
          f * 13,
          f * 3,
          0,
          0,
          tau,
        );
        c.stroke();
      }
    }
    c.restore();
  }
  if (!regions.trees.length) return;
  for (const [u, v] of regions.trees) {
    c.save();
    c.translate(x + iw * u, y + ih * v);
    c.scale(u > 0.5 ? -1 : 1, 1);
    c.globalAlpha = 0.84;
    branch(c, ih * 0.038, 3, 23, t, wind, n.season);
    c.restore();
  }
  if (!reduced && ["spring", "autumn"].includes(n.season)) {
    for (let i = 0; i < 23; i++) {
      const [u, v] = regions.trees[i % regions.trees.length];
      const f = (seed(i) + t * (0.042 + 0.043 * seed(i + 90))) % 1;
      const px =
        x +
        iw * (u + f * (0.18 + n.wind * 0.24)) +
        Math.sin(t * 1.5 + i) * wind * 32;
      const py =
        y + ih * (v + (0.92 - v) * f) + Math.sin(i + t * 2.4) * wind * 13;
      c.save();
      c.globalAlpha = Math.min(1, f * 8, (1 - f) * 7) * 0.89;
      c.translate(px, py);
      c.scale(1, Math.cos(t * 2 + i));
      leaf(
        c,
        ih * (0.007 + 0.012 * seed(i)),
        n.season === "spring" ? "#ffd5e4" : "#da8137",
        t * 1.8 + i,
      );
      c.restore();
    }
  }
}
