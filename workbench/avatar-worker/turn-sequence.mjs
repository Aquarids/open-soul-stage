import { contours, checkWidths, bakeWidths } from "./turn-width.mjs";
import { align } from "./turn-alignment.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { boxesFromAlpha } from "../../src/modules/avatar/motion/alpha-boxes.mjs";
import { actorRenderer } from "./spatial-preview.mjs";
import {
  bearing,
  turnLead,
  turnScale,
} from "../../src/modules/avatar/motion/turn.mjs";
const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
function measure(data, w, l, t, r, b) {
  const rows = [];
  for (let y = t; y < b; y++) {
    let a = r,
      z = l,
      count = 0;
    for (let x = l; x < r; x++)
      if (data[4 * (y * w + x) + 3] > 104) {
        a = Math.min(a, x);
        z = Math.max(z, x);
        count++;
      }
    if (count >= Math.max(3, (b - t) * 0.008)) rows.push({ y, a, z, count });
  }
  if (!rows.length) throw Error("转身原画为空");
  const top = rows[0].y,
    foot = rows.at(-1).y,
    h = foot - top;
  if (h < (b - t) * 0.72) throw Error("转身人物不完整");
  const mid = rows.filter((s) => s.y > top + h * 0.36 && s.y < top + h * 0.48);
  if (!mid.length) throw Error("转身缺少躯干");
  const center = median(
    mid.map(({ y, a, z, count }) => {
      let n = 0;
      for (let x = a; x <= z; x++)
        if (data[4 * (y * w + x) + 3] > 104 && ++n >= count / 2) return x;
    }),
  );
  const width = median(mid.map((s) => s.count)) / h;
  const legs = rows.filter((s) => s.y > top + h * 0.81 && s.y < top + h * 0.9);
  const pivot = legs.length ? median(legs.map((s) => (s.a + s.z) / 2)) : center;
  return {
    contours: contours(rows, top, h),
    center,
    pivot,
    top,
    foot,
    h,
    width,
  };
}
export function registerArc(
  { data, width: w, height: h },
  start,
  end,
  poses = [],
) {
  const boxes = boxesFromAlpha(data, 3, 4, true, w, h);
  return boxes.map(([l, t, r, b], i) => {
    const q = measure(
      data,
      w,
      Math.round(l * w),
      Math.round(t * h),
      Math.round(r * w),
      Math.round(b * h),
    );
    poses.push(q);
    if (q.h < h * 0.155 || q.h > h * 0.3 || q.width < 0.035 || q.width > 0.44)
      throw Error("转身第" + (i + 1) + "格比例异常");
    const mix = (k) => start[k] + ((end[k] - start[k]) * (i + 1)) / 13;
    const axis = q.pivot - ((mix("pivot") - 512) * q.h) / mix("h");
    return [l, t, r, b, axis / w, q.foot / h, q.top / h, mix("h"), mix("foot")];
  });
}
export async function inspectArc({
  actor,
  bytes,
  arc,
  registered = false,
  widthChecked = false,
}) {
  const tex = await loadImage(Buffer.from(bytes, "base64"));
  const ctx = createCanvas(tex.width, tex.height).getContext("2d");
  ctx.drawImage(tex, 0, 0);
  const directions = ["front", "right", "back"];
  const staticRender = await actorRenderer({
    ...actor,
    sheets: [null, null, null, ...actor.sheets.slice(3)],
  });
  const endpoints = [arc, arc + 1].map((i) => {
    const image = staticRender(1 + i, false, 0, directions[i]);
    const ref = image.getContext("2d").getImageData(0, 0, 1024, 1536);
    return { image: ref, q: measure(ref.data, 1024, 0, 0, 1024, 1536) };
  });
  const source = ctx.getImageData(0, 0, tex.width, tex.height),
    poses = [];
  const [a, b] = endpoints.map((v) => v.q);
  let frames = registerArc(source, a, b, poses);
  let corrected;
  if (!registered && align(ctx, source, frames, endpoints, poses)) {
    poses.length = 0;
    frames = registerArc(
      ctx.getImageData(0, 0, tex.width, tex.height),
      a,
      b,
      poses,
    );
  }
  if (!registered || !widthChecked) {
    bakeWidths(
      ctx,
      ctx.getImageData(0, 0, tex.width, tex.height),
      frames,
      poses,
      [a, b],
    );
    corrected = bytes = ctx.canvas.toBuffer("image/png").toString("base64");
    frames = registerArc(ctx.getImageData(0, 0, tex.width, tex.height), a, b);
  }
  const sheets = [null, null, null, ...actor.sheets.slice(3)];
  sheets[arc + 1] = { bytes, frames };
  const render = await actorRenderer({ ...actor, sheets });
  const sheet = createCanvas(7 * 272, 2 * 446),
    c = sheet.getContext("2d");
  c.fillStyle = "#1b2537";
  c.fillRect(0, 0, sheet.width, sheet.height);
  const start = directions[arc],
    end = directions[arc + 1];
  render(0, false, 0, start);
  const metrics = [];
  for (let i = 0; i <= 13; i++) {
    let low = 0,
      high = 0.27;
    for (let n = 0; n < 20; n++) {
      const mid = (low + high) / 2;
      if (bearing(0, 90, mid) < (90 * i) / 13) low = mid;
      else high = mid;
    }
    const img =
      i === 0
        ? render(1, false, 0, start)
        : render(
            2 + (arc ? 0 : turnLead) + high * turnScale,
            false,
            0,
            undefined,
            {
              facing: end,
              destination: undefined,
              path: { elapsed: 0, walking: false },
            },
          );
    const actual = measure(
      img.getContext("2d").getImageData(0, 0, 1024, 1536).data,
      1024,
      0,
      0,
      1024,
      1536,
    );
    metrics.push(actual);
    const x = (i % 7) * 272,
      y = Math.floor(i / 7) * 446;
    c.drawImage(img, 32, 0, 960, 1536, x, y, 272, 435.2);
    c.fillStyle = "#a6c8eb50";
    for (const level of [310, 395, 633, 965, 1480])
      c.fillRect(x, y + (level * 272) / 960, 272, 1);
    c.fillStyle = "#58e1d7cf";
    for (const band of actual.contours)
      for (const edge of [band.left, band.right])
        c.fillRect(
          x + ((edge - 32) * 272) / 960 - 1,
          y + (band.y * 272) / 960 - 7,
          2,
          14,
        );
    if (i === 0 || i === 13) {
      c.strokeStyle = "#fdd197";
      c.lineWidth = 3;
      c.strokeRect(x + 2, y + 2, 268, 441);
    }
    if (!i)
      render(2, false, 0, undefined, {
        facing: end,
        destination: undefined,
        path: { elapsed: 0, walking: false },
      });
  }
  const jumps = metrics.slice(1).map((m, i) => Math.abs(m.h - metrics[i].h));
  if (Math.max(...jumps) > 65) throw Error("转身相邻帧高度跳变");
  return {
    frames,
    metrics,
    faults: checkWidths(metrics),
    corrected,
    proof: sheet.toBuffer("image/png").toString("base64"),
  };
}
