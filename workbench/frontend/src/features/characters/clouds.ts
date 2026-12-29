import type { World } from "./environment";
type View = {
  x: number;
  y: number;
  iw: number;
  ih: number;
  w: number;
  h: number;
};
const mod = (v: number) => v - Math.floor(v);
export function cloudBank() {
  let offset = 0,
    last = 0,
    next = 0,
    flash = -10;
  return function paint(
    c: CanvasRenderingContext2D,
    v: View,
    world: Pick<World, "nature"> & {
      place: Pick<World["place"], "indoor" | "windows" | "layers" | "skyline">;
    },
    t: number,
    day: number,
    reduced: boolean,
    rumble: () => void,
  ) {
    const a = world.nature;
    if (!a) return;
    const dt = Math.max(0, Math.min(0.12, t - last));
    last = t;
    if (!reduced)
      offset +=
        dt *
        (a.cloudSpeed ?? 0) *
        0.0032 *
        (1 + (a.gust ?? 0) * 0.22 * Math.pow(Math.sin(t * 0.73), 8));
    const cover = a.overcast ?? 0.15;
    const boxes = world.place.indoor
      ? world.place.windows
      : world.place.layers?.sky;
    const sky = world.place.skyline;
    if (boxes?.length) {
      const l = Math.min(...boxes.map((b) => b[0])),
        r = Math.max(...boxes.map((b) => b[2]));
      const top = Math.min(...boxes.map((b) => b[1])),
        bottom = Math.max(...boxes.map((b) => b[3]));
      const w = (r - l) * v.iw,
        h =
          (bottom - top) *
          v.ih *
          (sky ? sky.horizon * 0.85 : world.place.indoor ? 0.52 : 1);
      c.save();
      c.beginPath();
      for (const [x, y, right, b] of boxes)
        c.rect(
          v.x + x * v.iw,
          v.y + y * v.ih,
          (right - x) * v.iw,
          (b - y) * v.ih,
        );
      c.clip();
      c.translate(v.x + l * v.iw, v.y + top * v.ih);
      for (let i = 0; i < Math.ceil(5 + cover * 12); i++) {
        const scale = 0.45 + mod(i * 0.381) * 0.7;
        const x = (mod(i * 0.618 + offset * scale) * 1.8 - 0.4) * w;
        const y = h * (0.12 + 0.65 * mod(i * 0.387 + 0.4));
        const radius = w * (0.105 + cover * 0.14) * scale;
        c.save();
        c.translate(x, y);
        c.scale(1, Math.min(0.4, (h * 0.2) / radius));
        const shade = day * (1 - cover * 0.56);
        for (let n = -2; n <= 2; n++) {
          const cx = n * radius * 0.48,
            cy = (Math.abs(n) * 0.25 + Math.sin(i + n) * 0.31) * radius;
          const g = c.createRadialGradient(
            cx,
            cy,
            0,
            cx,
            cy,
            radius * (0.68 + 0.31 * mod((i + n) * 0.61)),
          );
          const color =
            "rgba(" +
            Math.round(53 + 202 * shade) +
            "," +
            Math.round(64 + 191 * shade) +
            "," +
            Math.round(88 + 167 * shade) +
            ",";
          g.addColorStop(0, color + (0.26 + cover * 0.25) + ")");
          g.addColorStop(0.56, color + ".18)");
          g.addColorStop(1, color + "0)");
          c.fillStyle = g;
          c.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        }
        c.restore();
      }
      c.restore();
    }
    if (a.mist) {
      const fog = c.createLinearGradient(0, v.y + v.ih * 0.2, 0, v.y + v.ih);
      const tone = day > 0.5 ? "200,210,218" : "72,85,107";
      fog.addColorStop(0, "rgba(" + tone + "," + a.mist * 0.74 + ")");
      fog.addColorStop(0.38, "rgba(" + tone + "," + a.mist * 0.94 + ")");
      fog.addColorStop(
        1,
        "rgba(" +
          tone +
          "," +
          a.mist * (world.place.indoor ? 0.85 : 0.16) +
          ")",
      );
      c.fillStyle = fog;
      c.fillRect(0, 0, v.w, v.h);
    }
    if (a.sky !== "thunder" || reduced) {
      next = 0;
      flash = -10;
      return;
    }
    if (!next) next = t + 2.5;
    if (t >= next) {
      flash = t;
      next = t + 9 + Math.random() * 16;
      rumble();
    }
    if (t - flash < 1.2) {
      c.fillStyle =
        "rgba(217,229,255," + 0.34 * Math.exp(-4 * (t - flash)) + ")";
      c.fillRect(0, 0, v.w, v.h);
    }
  };
}
