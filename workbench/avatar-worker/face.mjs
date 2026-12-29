import { createCanvas, loadImage } from "@napi-rs/canvas";
const fail = (message) => {
  throw Error("invalid face sheet " + message);
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export async function faceCells(bytes) {
  if (!bytes) fail("缺少五官素材");
  const image = await loadImage(bytes);
  const w = Math.floor(image.width / 2),
    h = Math.floor(image.height / 3);
  if (w < 64 || h < 64 || w * h > 4000000) fail("素材尺寸异常");
  return ["前发", "眼白", "虹膜", "闭眼睫毛", "眉毛", "鼻尖"].map((name, i) => {
    const canvas = createCanvas(w, h),
      c = canvas.getContext("2d");
    c.drawImage(image, -(i % 2) * w, -Math.floor(i / 2) * h);
    const pixels = c.getImageData(0, 0, w, h).data;
    const occupied = new Uint32Array(h);
    for (let j = 0; j < w * h; j++)
      if (pixels[4 * j + 3] >= 110) occupied[Math.floor(j / w)]++;
    let start = 0,
      end = h;
    for (const reverse of [false, true]) {
      const band = reverse ? occupied.slice().reverse() : occupied;
      const gap = band.findIndex((n, y) => !n && y < h * 0.12);
      if (gap <= 0) continue;
      const next = band.findIndex((n, y) => n && y > gap);
      if (next - gap < h * 0.08 || next > h * 0.8) continue;
      if (reverse) end = h - next;
      else start = next;
    }
    let left = w,
      top = h,
      right = 0,
      bottom = 0,
      count = 0;
    for (let y = start; y < end; y++)
      for (let x = 0; x < w; x++) {
        if (pixels[(y * w + x) * 4 + 3] < 110) continue;
        left = Math.min(x, left);
        top = Math.min(y, top);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
        count++;
      }
    const width = right - left + 1,
      height = bottom - top + 1;
    if (
      count < w * h * 0.001 ||
      count > w * h * 0.8 ||
      width < w * 0.06 ||
      height < 3
    )
      fail(name + "缺失");
    if (i === 1) {
      let whites = 0,
        total = 0;
      for (
        let y = Math.floor(top + height * 0.48);
        y < top + height * 0.75;
        y++
      )
        for (
          let x = Math.floor(left + width * 0.4);
          x < left + width * 0.72;
          x++
        ) {
          const j = (y * w + x) * 4;
          total++;
          if (
            pixels[j + 3] > 200 &&
            Math.min(...pixels.subarray(j, j + 3)) > 155
          )
            whites++;
        }
      if (whites < total * 0.6) fail("眼白中心不透明度不足或含瞳孔");
    }
    if (i === 2 && (height / width < 0.65 || height / width > 1.6))
      fail("虹膜形状异常");
    if ((i === 3 || i === 4) && height > width * 0.6) fail(name + "形状异常");
    return [canvas, left, top, width, height];
  });
}
function part(
  cell,
  id,
  name,
  cx,
  cy,
  width,
  height,
  mirror = false,
  angle = 0,
) {
  const w = Math.round(width),
    h = Math.round(height + Math.abs(Math.sin(angle)) * width),
    canvas = createCanvas(w, h),
    ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  if (mirror) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.translate(w / 2, h / 2);
  ctx.rotate(angle);
  ctx.drawImage(...cell, -w / 2, -height / 2, w, height);
  return {
    id,
    name,
    canvas,
    x: Math.round(cx - w / 2),
    y: Math.round(cy - h / 2),
    w,
    h,
  };
}
function aperture([canvas, x, y, width, height]) {
  const pixels = canvas.getContext("2d").getImageData(x, y, width, height).data;
  const rows = [];
  for (let j = 0; j < height; j++) {
    let left = width,
      right = -1,
      ink = 0;
    for (let i = 0; i < width; i++) {
      const k = 4 * (j * width + i);
      if (pixels[k + 3] < 128) continue;
      ink++;
      if (Math.min(pixels[k], pixels[k + 1], pixels[k + 2]) < 145) continue;
      left = Math.min(left, i);
      right = Math.max(right, i);
    }
    rows.push({ left, right, ink, span: right - left + 1 });
  }
  const widest = Math.max(...rows.map((row) => row.span));
  const core = rows.filter((row) => row.span >= widest * 0.94);
  const mean = (k) => core.reduce((a, b) => a + b[k], 0) / core.length;
  const top = rows.findIndex((row) => row.ink >= widest * 0.4);
  const bottom = rows.findLastIndex((row) => row.span >= widest * 0.16) + 1;
  if (widest < width * 0.35 || bottom <= top) fail("眼白轮廓无法定位");
  return {
    left: mean("left") / width,
    right: (mean("right") + 1) / width,
    top: top / height,
    bottom: bottom / height,
  };
}
export async function faceParts(bytes, plate, a, boxes, brows) {
  if (!plate) fail("无五官底脸缺失");
  const [hair, eye, iris, lash, brow, nose] = await faceCells(bytes);
  const span = a.eyeR[0] - a.eyeL[0],
    cx = (a.eyeR[0] + a.eyeL[0]) / 2,
    eyeY = (a.eyeR[1] + a.eyeL[1]) / 2;
  const f = a.features;
  if (!f) fail("需要五官辅助线");
  const chin = f.chin[1],
    fh = (chin - eyeY) * 2.58;
  const [surface, sx, sy, sw, sh] = plate;
  const row = surface
    .getContext("2d")
    .getImageData(sx, sy + sh * (1 - (chin - f.mouth[1]) / fh), sw, 1)
    .data.filter((_, i) => i % 4 === 3);
  const extent =
    (row.findLastIndex((n) => n > 125) - row.findIndex((n) => n > 125) + 1) /
    sw;
  const width = clamp(
    (f.jawR[0] - f.jawL[0] + span * 0.06) / extent,
    2.17 * span,
    2.86 * span,
  );
  const base = part(plate, "head", "顔", cx, chin - fh / 2, width, fh);
  const pieces = [base];
  const shape = aperture(eye);
  for (const side of ["L", "R"]) {
    const [x, y] = a["eye" + side],
      flip = side === "R",
      label = flip ? "左" : "右";
    const inside = f["inner" + side][0],
      outside = f["outer" + side][0];
    const upper = f["upper" + side][1],
      lower = f["lower" + side][1];
    const w = Math.abs(inside - outside),
      h = lower - upper;
    if (w <= 0 || h <= 0) fail("眼角或眼缘坐标无效");
    const width = w / (shape.right - shape.left);
    const height = h / (shape.bottom - shape.top);
    const eyeX = outside + (flip ? -1 : 1) * width * (0.5 - shape.left);
    const eyeY = upper + height * (0.5 - shape.top);
    const diameter = Math.min(w * 0.61, h * 0.91);
    const browPos = f["brow" + side];
    const tilt = brows.length
      ? Math.min(0.49, Math.atan(brows[0].slope) + 0.18)
      : 0.18;
    pieces.push(
      part(eye, "eye" + side, label + "眼白", eyeX, eyeY, width, height, flip),
      part(
        iris,
        "iris" + side,
        label + "瞳孔",
        x,
        y,
        diameter,
        (diameter * iris[4]) / iris[3],
      ),
      part(
        lash,
        "lid" + side,
        label + "上睫毛",
        x,
        y + span * 0.06,
        w,
        w * clamp(lash[4] / lash[3], 0.11, 0.21),
        flip,
      ),
      part(
        brow,
        "brow" + side,
        label + "眉",
        ...browPos,
        w * 0.9,
        w * 0.145,
        flip,
        tilt,
      ),
    );
  }
  const bridge = part(
    nose,
    "nose",
    "鼻",
    ...f.nose,
    span * 0.065,
    span * 0.078,
  );
  pieces.push(bridge);
  const top = Math.max(0, boxes.head[1]),
    height = (eyeY - top) * 1.535;
  const fringe = part(
    hair,
    "fringe",
    "前髪",
    cx,
    top + height / 2,
    span * 5.12,
    height,
  );
  const ctx = fringe.canvas.getContext("2d");
  const line = ctx.getImageData(0, Math.floor(eyeY - top), fringe.w, 1).data;
  const middle = Math.floor(fringe.w / 2);
  let l = middle,
    r = middle;
  while (l > 0 && line[l * 4 + 3] < 100) l--;
  while (r < fringe.w && line[r * 4 + 3] < 100) r++;
  if (r - l < span * 1.42)
    fail("前发遮挡双眼，请增大透明脸部开口，刘海不要盖住睫毛");
  fringe.x = Math.round(cx - (l + r) / 2);
  return { pieces, fringe };
}

export async function rearPlate(bytes) {
  const img = await loadImage(bytes),
    { width: w, height: h } = img;
  const canvas = createCanvas(w, h),
    ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const p = ctx.getImageData(0, 0, w, h).data;
  let l = w,
    r = 0,
    t = h,
    b = 0;
  for (let i = 0; i < w * h; i++) {
    if (p[i * 4 + 3] < 110) continue;
    const x = i % w,
      y = Math.floor(i / w);
    l = Math.min(l, x);
    r = Math.max(r, x);
    t = Math.min(t, y);
    b = Math.max(b, y);
  }
  if (r - l < w * 0.2 || b - t < h * 0.2) fail("后发素材缺失");
  return [canvas, l, t, r - l + 1, b - t + 1];
}
export function measuredFace(rig, atlas) {
  const { a, sprite } = rig;
  const result = { ...a.features };
  const center = ([, , w, h, x, y]) => [x + w / 2, y + h / 2];
  for (const side of ["L", "R"]) {
    const [u, v, w, h, x, y] = sprite["eye" + side];
    const bounds = aperture([atlas, u, v, w, h]);
    const left = x + w * bounds.left,
      right = x + w * bounds.right;
    result["eye" + side] = center(sprite["iris" + side]);
    result["brow" + side] = center(sprite["brow" + side]);
    result["outer" + side] = [
      side === "L" ? left : right,
      a.features["outer" + side][1],
    ];
    result["inner" + side] = [
      side === "L" ? right : left,
      a.features["inner" + side][1],
    ];
    result["upper" + side] = [(left + right) / 2, y + h * bounds.top];
    result["lower" + side] = [(left + right) / 2, y + h * bounds.bottom];
  }
  result.nose = center(sprite.nose);
  result.mouth = center(sprite.mouth);
  const [u, v, w, h, x, y] = sprite.head;
  const pixels = atlas.getContext("2d").getImageData(u, v, w, h).data;
  function edges(row) {
    let first = w,
      last = -1;
    for (let col = 0; col < w; col++)
      if (pixels[(row * w + col) * 4 + 3] > 125) {
        first = Math.min(col, first);
        last = col;
      }
    if (first > last) fail("底脸轮廓缺失");
    return [x + first, x + last + 1];
  }
  const bottom = Math.floor(
    pixels.findLastIndex((n, i) => i % 4 === 3 && n > 125) / (w * 4),
  );
  const [l, r] = edges(bottom);
  result.chin = [(l + r) / 2, y + bottom + 1];
  for (const key of ["jaw", "cheek"]) {
    for (const side of ["L", "R"]) {
      const level = a.features[key + side][1];
      const pair = edges(Math.round(level - y));
      result[key + side] = [pair[side === "L" ? 0 : 1], level];
    }
  }
  return result;
}
