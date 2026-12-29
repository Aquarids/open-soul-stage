import { createCanvas, loadImage } from "@napi-rs/canvas";
import { boxesFromAlpha } from "../../src/modules/avatar/motion/alpha-boxes.mjs";
import { bounds, renderSheet } from "./view-audit.mjs";
import { solveWidths } from "./width-fit.mjs";

const limit = (n, l, h) => Math.min(h, Math.max(l, n));
function hemline(box) {
  for (let i = 50; i <= 74; i++) {
    const [l, r] = box.at(i / 100);
    if (r - l < box.body[2] * box.height * 0.66)
      return Math.max(810, 38 + (1442 * i) / 100);
  }
  return 850;
}
export async function fitStride(bytes, views, attempts) {
  const image = await loadImage(Buffer.from(bytes, "base64"));
  const { width: w, height: h } = image;
  const c = createCanvas(w, h).getContext("2d");
  c.drawImage(image, 0, 0);
  const frames = boxesFromAlpha(
    c.getImageData(0, 0, w, h).data,
    3,
    2,
    false,
    w,
    h,
  );
  const result = [];
  for (const rear of [false, true]) {
    const ref = views[rear ? 2 : 1].box;
    const tiles = rear ? frames.slice(3) : frames.slice(0, 3);
    const hem = hemline(ref);
    const sheet = (cal) => {
      const [body, arm, leg] = tiles.map((f) => [...f]);
      if (rear) body.push(cal.shoulder, cal.stance, 0);
      else body.push(24, 0, 0, 1, 1, -66, 0);
      leg.push(
        hem,
        cal.head,
        cal.chest,
        cal.skirt,
        cal.leg,
        ref.body[2] * 721 - 24,
      );
      return { bytes, frames: [body, arm, leg] };
    };
    const start = {
      head: 1,
      chest: 1,
      skirt: 1,
      leg: 0.78,
      stance: (ref.stance ?? 0.08) * 721,
      shoulder: 115,
    };
    const measure = async (cal) =>
      bounds((await renderSheet(sheet(cal), rear))(0, 0)).body;
    const adjust = (p, err, delta) => {
      const q = { ...p };
      for (const [i, key] of ["head", "chest", "skirt", "leg"].entries()) {
        q[key] = limit(p[key] / (1 + err[i]), 0.56, 1.42);
      }
      if (rear) {
        q.shoulder = limit(p.shoulder - delta[1] * 575, 85, 145);
        q.stance = limit(p.stance - delta[3] * 470, 44, 105);
      }
      return q;
    };
    const cal = await solveWidths(ref.body, start, measure, adjust, attempts);
    result.push({ sheet: sheet(cal.params), cal });
  }
  return result;
}
