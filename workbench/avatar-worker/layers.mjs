import { cleanCloth } from "../../src/modules/avatar/motion/mesh.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
export async function readPlates(bytes) {
  if (!bytes) return [];
  const image = await loadImage(bytes);
  const cells = [];
  for (let i = 0; i < 6; i++) {
    const w = Math.floor(image.width / 2),
      h = Math.floor(image.height / 3);
    const canvas = createCanvas(w, h),
      c = canvas.getContext("2d");
    c.drawImage(image, -(i % 2) * w, -Math.floor(i / 2) * h);
    const p = c.getImageData(0, 0, w, h).data;
    let l = w,
      r = 0,
      t = h,
      b = 0,
      count = 0;
    for (let j = 0; j < w * h; j++)
      if (p[4 * j + 3] > 128) {
        const x = j % w,
          y = Math.floor(j / w);
        l = Math.min(l, x);
        r = Math.max(r, x);
        t = Math.min(t, y);
        b = Math.max(b, y);
        count++;
      }
    if (
      count < w * h * 0.025 ||
      count > w * h * 0.85 ||
      r - l < w * 0.16 ||
      b - t < h * 0.12
    ) {
      cells.push(null);
      continue;
    }

    cells.push([canvas, l, t, r - l + 1, b - t + 1]);
  }
  if (!cells[4] || !cells[5]) throw Error("invalid part hand sheet");
  return cells;
}

export function splitLayers(ordered, a, boxes, spec, plates, source) {
  const lookup = (id) => ordered.find((p) => p.id === id);
  const top = lookup("torso"),
    skirt = lookup("skirt");
  const [cx, ny] = a.neck,
    wy = a.waist[1],
    eyeY = (a.eyeL[1] + a.eyeR[1]) / 2,
    span = a.eyeR[0] - a.eyeL[0];
  const extra = [],
    used = [];
  function layer(id, name, bounds) {
    const [x, y, r, b] = bounds.map(Math.round);
    const canvas = createCanvas(r - x, b - y);
    return { id, name, canvas, x, y, w: canvas.width, h: canvas.height };
  }
  function context(p) {
    const c = p.canvas.getContext("2d");
    c.setTransform(1, 0, 0, 1, -p.x, -p.y);
    c.globalCompositeOperation = "source-over";
    return c;
  }
  function enough(p) {
    const pix = p.canvas.getContext("2d").getImageData(0, 0, p.w, p.h).data;
    let n = 0;
    for (let i = 3; i < pix.length; i += 4)
      if (pix[i] > 95 && ++n > 36) return true;
    return false;
  }
  function extract(id, name, from, draw) {
    const p = layer(id, name, [
      from.x,
      from.y,
      from.x + from.w,
      from.y + from.h,
    ]);
    const c = context(p);
    c.save();
    c.beginPath();
    draw(c);
    c.clip();
    c.drawImage(from.canvas, from.x, from.y);
    c.restore();
    if (!enough(p)) return;
    const base = context(from);
    base.save();
    base.globalCompositeOperation = "destination-out";
    if (id === "hairBack" || id === "tail") {
      base.beginPath();
      draw(base);
      base.fillStyle = "#000";
      base.fill();
    } else base.drawImage(p.canvas, p.x, p.y);
    base.restore();
    extra.push(p);
    return p;
  }
  function fill(part, idx, rect) {
    if (!plates[idx]) return;
    const c = context(part);
    c.save();
    c.globalCompositeOperation = "destination-over";
    c.drawImage(...plates[idx], ...rect);
    c.restore();
    used.push(part.id);
  }
  for (const [id, name, parent] of [
    ["tail", "尾巴", skirt],
    ["accessory", "胸饰", top],
  ]) {
    let polygon = spec.contours?.[id];
    if (!polygon?.length) continue;
    const piece = extract(id, name, parent, (c) => {
      for (const [x, y] of polygon) c.lineTo(x * 1024, y * 1536);
      c.closePath();
    });
    if (piece && id === "tail") {
      const c = context(piece);
      c.save();
      c.beginPath();
      for (const [x, y] of polygon) c.lineTo(x * 1024, y * 1536);
      c.clip();
      c.drawImage(source, 0, 0);
      c.restore();
    }
  }
  used.push("head");
  const l = a.shoulderL[0],
    r = a.shoulderR[0],
    pad = (r - l) * 0.13;
  const rear = extract("hairBack", "後髪", top, (c) => {
    c.rect(top.x, top.y, Math.max(0, l - pad - top.x), top.h);
    c.rect(r + pad, top.y, Math.max(0, top.x + top.w - r - pad), top.h);
  });
  if (plates[0]) {
    const fringe = lookup("fringe");
    const extent = spec.garment && spec.identityBack;
    const bottom = extent ? extent[3] : Math.max(ny + 38, boxes.head[3]);
    const width = extent
      ? extent[2] - extent[0]
      : Math.min(boxes.head[2] - boxes.head[0], fringe.w * 1.68);
    const rearTop = extent
      ? Math.max(0, eyeY - span * 1.6)
      : fringe.y + fringe.h * 0.16;
    let rearWidth = width;
    if (!extent && spec.features && bottom > ny + span) {
      const [surface, x, y, w, h] = plates[0];
      const fraction = Math.min(
        0.9,
        Math.max(0.1, (ny + span * 0.4 - rearTop) / (bottom - rearTop)),
      );
      const row = surface
        .getContext("2d")
        .getImageData(x, y + fraction * h, w, 1)
        .data.filter((_, i) => i % 4 === 3);
      const coverage =
        (row.findLastIndex((v) => v > 140) -
          row.findIndex((v) => v > 140) +
          1) /
        w;
      if (coverage > 0.2)
        rearWidth = Math.max(
          width,
          Math.min(width * 1.48, span * 7.9, (r - l + span * 1.3) / coverage),
        );
    }
    const back = layer("hairBack", "後髪", [
      cx - rearWidth / 2,
      rearTop,
      cx + rearWidth / 2,
      bottom,
    ]);
    fill(back, 0, [back.x, back.y, back.w, back.h]);
    if (rear) Object.assign(rear, back);
    else extra.push(back);
  }
  fill(top, 2, [l - 10, ny + 8, r - l + 20, wy - ny + 17]);
  const [sl, st, sr, sb] = boxes.skirt;
  fill(skirt, 3, [sl + 12, st, sr - sl - 24, sb - st - 8]);
  if (extra.some((layer) => layer.id === "tail")) {
    const c = skirt.canvas.getContext("2d");
    const im = c.getImageData(-1, -1, skirt.w + 2, skirt.h + 2);
    cleanCloth(im.data, skirt.w, skirt.h);
    c.putImageData(im, -1, -1);
  }
  const behind = extra.filter((p) => p.id === "hairBack" || p.id === "tail");
  const front = extra.filter((p) => !behind.includes(p));
  ordered.unshift(...behind);
  ordered.push(...front);
  return {
    version: 3,
    parts: [...extra.map((p) => p.id), "fringe", "browL", "browR", "nose"],
    completed: used,
  };
}

export function handArt(plates, directions) {
  const pieces = [],
    anchors = {};
  for (const [index, id] of [
    [4, "paw"],
    [5, "point"],
  ]) {
    const cell = plates[index];
    if (!cell) continue;
    const [, , , w, h] = cell,
      scale = Math.min(1, 224 / Math.max(w, h));
    const canvas = createCanvas(
        Math.max(2, Math.round(w * scale)),
        Math.max(2, Math.round(h * scale)),
      ),
      c = canvas.getContext("2d");
    c.save();
    if (directions?.[id]?.mirror) {
      c.translate(canvas.width, 0);
      c.scale(-1, 1);
    }
    c.drawImage(...cell, 0, 0, canvas.width, canvas.height);
    c.restore();
    const pixels = c.getImageData(0, 0, canvas.width, canvas.height).data;
    function center(y0, y1) {
      let sum = 0,
        n = 0;
      for (let y = y0; y < y1; y++)
        for (let x = 0; x < canvas.width; x++)
          if (pixels[(y * canvas.width + x) * 4 + 3] > 100) {
            sum += x;
            n++;
          }
      return n ? sum / n : canvas.width / 2;
    }
    const wristY = Math.floor(canvas.height * 0.9);
    anchors[id] = {
      wrist: [center(wristY, canvas.height), wristY],
      tip: [center(0, Math.ceil(canvas.height * 0.08)), 0],
    };
    pieces.push({ id, canvas, x: 0, y: 0, w: canvas.width, h: canvas.height });
  }
  return { pieces, anchors };
}
