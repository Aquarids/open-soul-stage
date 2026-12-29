import { fitStride } from "./stride-fit.mjs";
import { buildPreview, posturePreview } from "./posture-preview.mjs";
import { sidePosture } from "./side-posture.mjs";
import { fitFootwear, dressFeet } from "./footwear.mjs";
import { dressArm } from "./sleeve.mjs";
import { defaultRepairLimit } from "../../src/modules/avatar/motion/repair-limit.mjs";
import { bindWrist } from "./wrist-blend.mjs";
import {
  calibrateTorso,
  torsoWidths,
  torsoCloseup,
  armLengthRatio,
  armLandmarks,
} from "./torso-fit.mjs";
import { readViews, viewAudit, bounds, renderSheet } from "./view-audit.mjs";
import { jointAudit } from "./garment-check.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { drawDancer } from "../../src/modules/avatar/motion/dance.mjs";
import { solveWidths, correctDirection, correctFront } from "./width-fit.mjs";
import {
  actionPose,
  bakeClip,
  actions,
} from "../../src/modules/avatar/motion/actions.mjs";
import { hemFit } from "../../src/modules/avatar/motion/cloth.mjs";
import { poseSheet, mouthViews } from "./poses.mjs";

const encoded = (c) => c.toBuffer("image/png").toString("base64");
const canvas = (w, h) => createCanvas(Math.round(w), Math.round(h));
async function sources(parts, pages) {
  const cache = new Map(),
    sources = {};
  for (const [name, part] of Object.entries(parts)) {
    if (!cache.has(part.page))
      cache.set(
        part.page,
        await loadImage(Buffer.from(pages[part.page], "base64")),
      );
    const img = cache.get(part.page);
    sources[name] = part.frames.map(([l, t, r, b]) => {
      const w = (r - l) * img.width,
        h = (b - t) * img.height;
      const c = canvas(w, h);
      c.getContext("2d").drawImage(
        img,
        l * img.width,
        t * img.height,
        w,
        h,
        0,
        0,
        c.width,
        c.height,
      );
      return c;
    });
  }
  return sources;
}
function continuousNeck(src, view, width, layers) {
  const image = src.neckSkin[view];
  const { width: w, height: h } = image;
  const pixels = image.getContext("2d").getImageData(0, 0, w, h).data;
  const spans = [];
  for (let y = 0; y < h; y++) {
    let left = w,
      right = -1;
    for (let x = 0; x < w; x++)
      if (pixels[(y * w + x) * 4 + 3] > 95) {
        left = Math.min(left, x);
        right = x;
      }
    if (right >= left)
      spans.push({ y, size: right - left + 1, center: (left + right + 1) / 2 });
  }
  if (!spans.length) throw Error("服装缺少颈肩轮廓");
  const middle = spans
    .slice(Math.floor(spans.length / 4), Math.ceil((spans.length * 3) / 4))
    .sort((a, b) => a.size - b.size);
  const stem = middle[Math.floor(middle.length / 4)];
  const scale = Math.min(
    width / w,
    (layers.neckWidth * width) / 344 / stem.size,
  );
  if (view === 0 && src.shoulders) {
    const widest = spans.reduce((a, b) => (a.size > b.size ? a : b));
    const extent = widest.y - stem.y;
    if (extent > 0 && widest.size > stem.size) {
      const floor = src.shoulders.y;
      const rise = src.neckRise;
      const full = canvas(width, rise + (floor * (h - stem.y)) / extent);
      const ctx = full.getContext("2d");
      for (let row = 0; row < full.height; row++) {
        const f = (row - rise) / floor;
        const t = Math.min(1, Math.max(0, f));
        const blend = t * t * (3 - 2 * t);
        const sx = scale + (src.shoulders.width / widest.size - scale) * blend;
        const cx = stem.center + (widest.center - stem.center) * blend;
        ctx.drawImage(
          image,
          0,
          stem.y + f * extent,
          w,
          extent / floor,
          width / 2 - cx * sx,
          row,
          w * sx,
          1,
        );
      }
      return { image: full, x: 0, y: -rise, w: width, h: full.height };
    }
  }
  const above = view === 1 ? 326 - 272 : Math.max(src.neckRise, stem.y * scale);
  const height = Math.max(above + layers.neckEnd, h * scale);
  const stemWidth =
    spans.find((row) => row.y >= (above * h) / height)?.size ?? stem.size;
  const horizontal =
    view === 0 ? Math.min(scale, layers.neckWidth / stemWidth) : scale;
  return {
    image,
    x: width / 2 - stem.center * horizontal,
    y: -above,
    w: w * horizontal,
    h: height,
  };
}
function collarOpening(torso, top, topY, hemY, width, neckWidth) {
  const layer = canvas(torso.width, torso.height);
  const ctx = layer.getContext("2d");
  const mid = layer.width / 2;
  ctx.drawImage(top, mid - width / 2, topY, width, hemY - topY);
  const alpha = ctx.getImageData(0, 0, layer.width, layer.height).data;
  const rows = [];
  for (let y = 0; y < hemY; y++) {
    let left = 0,
      right = layer.width - 1;
    const visible = (x) => alpha[4 * (y * layer.width + x) + 3] > 128;
    while (left < mid && !visible(left)) left++;
    while (right > mid && !visible(right)) right--;
    if (left === mid || right === mid) continue;
    if (!rows.length && right - left > neckWidth * 2) return;
    rows.push({ y, left: left + 1, right: right - 1 });
    if (right - left > layer.width * 0.75 && visible(mid)) break;
  }
  if (!rows.length) return;
  const c = torso.getContext("2d");
  neckWidth = Math.min(neckWidth, rows[0].right - rows[0].left);
  c.beginPath();
  c.moveTo(mid - neckWidth / 2, 0);
  c.lineTo(mid + neckWidth / 2, 0);
  for (const r of rows) c.lineTo(r.right, r.y);
  c.lineTo(layer.width, hemY);
  c.lineTo(layer.width, layer.height);
  c.lineTo(0, layer.height);
  c.lineTo(0, hemY);
  for (const r of rows.reverse()) c.lineTo(r.left, r.y);
  c.closePath();
  c.clip();
  return neckWidth;
}
function collarDrape(tile, width, hemY, layers) {
  const { width: w, height: h } = tile;
  const alpha = tile.getContext("2d").getImageData(0, 0, w, h).data;
  const mid = Math.floor(w / 2);
  for (let y = 0; y < (layers.underY * h) / hemY; y++) {
    const visible = (x) => alpha[(y * w + x) * 4 + 3] > 128;
    if (!visible(mid)) continue;
    let left = mid,
      right = mid;
    while (left > 0 && visible(left - 1)) left--;
    while (right < w - 1 && visible(right + 1)) right++;
    const band = ((right - left + 1) * width) / w;
    if (band < layers.neckWidth / 2) continue;
    if (band > layers.neckWidth * 1.5) return;
    const height = Math.ceil((layers.neckWidth * h) / hemY);
    const adjusted = canvas(w, h);
    const g = adjusted.getContext("2d");
    g.drawImage(tile, 0, 0);
    for (let row = 0; row < Math.min(height, h); row++) {
      const t = row / height;
      const k = 1 + (layers.neckWidth / band - 1) * (1 - t) * (1 - t);
      g.clearRect(0, row, w, 1);
      g.drawImage(tile, 0, row, w, 1, ((1 - k) * w) / 2, row, w * k, 1);
    }
    return { tile: adjusted, y: (-y * hemY) / (h - y) };
  }
}
function buildView(src, view, fit, behindHair = false) {
  const draw = (c, id, x, y, w, h) => {
    const item = src[id]?.[view];
    if (!item) return;
    c.getContext("2d").drawImage(item, x, y, w, h);
  };
  const side = view === 1;
  const torso = canvas(side ? 236 : 344, 474),
    sleeve = dressArm(
      src.arm[view],
      fit.sleeveless ? null : src.sleeves[view],
      view,
      fit.long,
      fit.openShoulder,
      fit.sleeve,
      src.wristwear?.[view],
    ),
    leg = canvas(218, 760);
  const garment = (id, y, w, h) =>
    draw(torso, id, (torso.width - w) / 2, y, w, h);
  const under = torso.getContext("2d");
  const layers = fit.neckLayout;
  const bridge =
    src.independentNeck && layers
      ? continuousNeck(src, view, torso.width, layers)
      : null;
  const collar =
    bridge &&
    !side &&
    src.top &&
    collarDrape(src.top[view], 328, src.bottom ? 286 : 474, layers);
  const topY = collar
    ? collar.y
    : layers
      ? layers.outerY
      : Number.isFinite(fit.collarTop)
        ? Math.min(24, Math.max(-30, fit.collarTop))
        : 24;
  under.save();
  if (bridge && view === 0 && !src.shoulders)
    src.joinWidth = collarOpening(
      torso,
      src.top[view],
      topY,
      src.bottom ? 339 : 474,
      328,
      layers.neckWidth,
    );
  if (src.bottom) {
    under.beginPath();
    under.rect(0, 0, torso.width, 170);
    under.clip();
  }
  if (layers) {
    if (!src.neckSkin) throw Error("服装缺少原模型的颈部图层");
    under.save();
    under.beginPath();
    under.rect(0, layers.underY, torso.width, torso.height);
    under.clip();
  }
  if (side && !layers && src.top && !fit.dressBody) {
    const neck = src.top[view],
      context = neck.getContext("2d");
    const data = context.getImageData(0, 0, neck.width, neck.height).data;
    let row = 0;
    while (row < neck.height) {
      let count = 0;
      for (let x = 0; x < neck.width; x++)
        if (data[(row * neck.width + x) * 4 + 3] > 128) count++;
      if (count > neck.width * 0.35) break;
      row++;
    }
    const edge = topY + (row / neck.height) * ((src.bottom ? 339 : 474) - topY);
    under.beginPath();
    under.rect(0, edge, torso.width, torso.height);
    under.clip();
  }
  const lining =
    bridge && behindHair ? canvas(torso.width, torso.height) : null;
  if (lining) {
    const inner = lining.getContext("2d");
    inner.beginPath();
    inner.rect(
      0,
      layers.underY,
      torso.width,
      (src.bottom ? 170 : torso.height) - layers.underY,
    );
    inner.clip();
    draw(lining, "trunk", (torso.width - 145) / 2, -18, 145, 410);
    draw(lining, "vest", (torso.width - 154) / 2, 53, 154, 302);
  } else {
    garment("trunk", -18, side ? 145 : 198, 410);
    garment("vest", 53, side ? 154 : 211, 302);
  }
  if (layers) {
    under.restore();
    if (bridge) {
      if (!behindHair)
        under.drawImage(bridge.image, bridge.x, bridge.y, bridge.w, bridge.h);
    } else
      garment(
        "neckSkin",
        0,
        (layers.neckWidth * torso.width) / 344,
        layers.neckEnd,
      );
  }
  under.restore();
  garment("shorts", 342, side ? 112 : 164, 94);
  if (src.bottom) {
    const panel = src.bottom[view],
      g = torso.getContext("2d");
    const { width: w, height: h } = panel,
      p = panel.getContext("2d").getImageData(0, 0, w, h).data;
    let left = w,
      right = 0;
    for (let y = 0; y < h * 0.15; y++)
      for (let x = 0; x < w; x++)
        if (p[4 * (y * w + x) + 3] > 110) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
    const inset = fit.flare
      ? 0
      : Math.max(
          0,
          Math.min(0.285, Math.min(left / w, 1 - right / w) + 0.015),
        ) * torso.width;
    g.save();
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(torso.width, 0);
    g.lineTo(torso.width, 167);
    g.lineTo(torso.width - inset, 267);
    g.lineTo(torso.width - inset, 345);
    g.lineTo(inset, 345);
    g.lineTo(inset, 267);
    g.lineTo(0, 167);
    g.closePath();
    g.clip();
    const jacket = collar?.tile ?? src.top[view];
    const width = side ? 228 : 328;
    const data = jacket
      .getContext("2d")
      .getImageData(0, 0, jacket.width, jacket.height).data;
    let required = 286;
    for (let x = Math.floor(torso.width / 3); x < (torso.width * 2) / 3; x++) {
      const upper = Math.floor(
        ((x - (torso.width - width) / 2) * jacket.width) / width,
      );
      const lower = Math.floor((x * w) / torso.width);
      let bottom = jacket.height - 1,
        start = 0;
      while (bottom > 0 && data[(bottom * jacket.width + upper) * 4 + 3] < 180)
        bottom--;
      while (start < h && p[(start * w + lower) * 4 + 3] < 180) start++;
      if (bottom > jacket.height / 2 && start < h / 3)
        required = Math.max(
          required,
          topY +
            ((286 + (188 * start) / h + 2 - topY) * jacket.height) / bottom,
        );
    }
    if (behindHair && bridge) {
      const coverage = canvas(torso.width, torso.height);
      const mask = coverage.getContext("2d");
      const high = Math.max(fit.flare ? 286 : 339, required);
      mask.drawImage(
        jacket,
        (torso.width - width) / 2,
        topY,
        width,
        high - topY,
      );
      const pixels = mask.getImageData(0, 0, torso.width, torso.height).data;
      const stripes = [];
      for (let y = 0; y < high; y++) {
        const solid = (x) => pixels[(y * torso.width + x) * 4 + 3] > 128;
        let left = 0,
          right = torso.width - 1;
        while (left < right && !solid(left)) left++;
        while (right > left && !solid(right)) right--;
        if (right > left) stripes.push({ left, right, y });
      }
      if (stripes.length) {
        g.save();
        g.beginPath();
        for (const { left, right, y } of stripes)
          g.rect(left, y, right - left + 1, 1);
        g.clip();
        g.drawImage(bridge.image, 0, topY, torso.width, high - topY);
        g.restore();
      }
    }
    g.drawImage(
      jacket,
      (torso.width - width) / 2,
      topY,
      width,
      Math.max(fit.flare ? 286 : 339, required) - topY,
    );
    g.restore();
  } else garment("top", topY, side ? 228 : 328, 474 - topY);
  garment("bottom", 286, torso.width, 188);

  if (view === 0) {
    draw(leg, "leg", 40, fit.short ? -82 : 0, 136, fit.short ? 737 : 655);
    if (fit.short) {
      const origin =
        fit.legStart != null
          ? Math.min(636, Math.round(636 * fit.legStart))
          : 515;
      draw(leg, "legs", 36, origin, 144, 679 - origin);
    } else {
      const layer = leg.getContext("2d");
      layer.save();
      layer.globalCompositeOperation = "destination-in";
      draw(leg, "legs", 19, 0, 178, 671);
      layer.restore();
      draw(leg, "legs", 19, 0, 178, 671);
    }
    const height = fit.boot ? 193 : 142;
    draw(leg, "shoes", 16, 760 - height, 186, height);
  }
  if (fit.dressBody) {
    under.clearRect(0, 0, torso.width, torso.height);
    garment("top", 0, side ? 218 : 334, 474);
  }
  const fitted = view ? fitFootwear(src, view, fit) : { tile: leg, axis: 109 };
  return { lining, torso, leg: fitted.tile, axis: fitted.axis, ...sleeve };
}
function headwear(c, src, view, x, y, span) {
  const item = src.headwear?.[view];
  if (!item) return;
  const width =
      span *
      (view === 1
        ? Math.min(0.83, Math.max(0.39, (item.width / item.height) * 0.76))
        : 1),
    natural = (width * item.height) / item.width,
    h = Math.min(span, natural);
  c.drawImage(
    item,
    x - width / 2,
    Math.max(0, y - Math.max(0, h - span * 0.51)),
    width,
    h,
  );
}
function directional(src, view, fit, atlas, rig, cal, separate = false) {
  const { lining, torso, skin, front, back, cuff, leg, axis } = buildView(
    src,
    view,
    fit,
    view === 1,
  );
  const side = view === 1,
    head = src[side ? "sideHair" : "rearHair"][0],
    tail = rig.sprite.tail && src[side ? "sideTail" : "rearTail"][0];
  const top = canvas(side ? 500 : 676, 800),
    c = top.getContext("2d");
  const hairHeight = Math.min(
    798,
    (top.width * head.height) / head.width,
    cal.height,
  );
  const hairWidth = (hairHeight * head.width) / head.height;
  const skull = side ? (cal.posture?.skull ?? 0) : 0;
  const hair = () =>
    c.drawImage(
      head,
      (top.width - hairWidth) * (side ? 0.69 : 0.5) + skull,
      0,
      hairWidth,
      hairHeight,
    );
  let collarShift = 0;
  if (side && !fit.dressBody) {
    const neck = rig.sprite.neck;
    if (neck && fit.neckLayout && src.independentNeck) {
      const bridge = continuousNeck(src, view, torso.width, fit.neckLayout);
      if (lining) c.drawImage(lining, top.width * 0.69 - torso.width / 2, 326);
      const pixels = head
        .getContext("2d")
        .getImageData(0, 0, head.width, head.height).data;
      let jaw;
      for (let y = head.height - 1; y >= 0 && !jaw; y--) {
        let from = head.width,
          to = 0;
        for (let x = Math.floor(head.width / 2); x < head.width; x++) {
          const i = (y * head.width + x) * 4;
          if (
            pixels[i + 3] > 128 &&
            pixels[i] > pixels[i + 2] &&
            pixels[i] > pixels[i + 1]
          ) {
            from = Math.min(from, x);
            to = x;
          }
        }
        if (to - from >= head.width / 10)
          jaw =
            skull +
            (top.width - hairWidth) * 0.69 +
            (hairWidth * from) / head.width;
      }

      const anchor = top.width * 0.69;
      const shift = (jaw ?? anchor) - anchor;
      const edge = torso
        .getContext("2d")
        .getImageData(0, 0, torso.width, torso.height).data;
      let line = 0,
        center = 0,
        samples = 0;
      while (line < torso.height && samples < torso.width) {
        for (let x = 0; x < torso.width; x++)
          if (edge[(line * torso.width + x) * 4 + 3] > 128) {
            center += x;
            samples++;
          }
        line++;
      }
      if (samples) collarShift = shift + torso.width / 2 - center / samples;
      const contacts = [];
      for (
        let x = Math.floor(torso.width / 2);
        x < Math.min(torso.width, torso.width / 2 + bridge.w / 2);
        x++
      ) {
        for (let y = 0; y < torso.height; y++) {
          if (edge[(y * torso.width + x) * 4 + 3] > 128) {
            contacts.push(y);
            break;
          }
        }
      }
      contacts.sort((a, b) => a - b);
      const join =
        contacts[Math.floor(contacts.length * 0.75)] ?? fit.neckLayout.underY;
      const height = Math.max(
        bridge.h,
        join - bridge.y + fit.neckLayout.neckEnd,
      );
      c.save();
      c.translate(anchor + shift, 326 + bridge.y);
      c.transform(1, 0, -shift / (height + join + bridge.w), 1, 0, 0);
      c.drawImage(
        bridge.image,
        bridge.x - torso.width / 2,
        0,
        bridge.w,
        height,
      );
      c.restore();
    } else if (neck && fit.neckLayout) {
      const w = (fit.neckLayout.neckWidth * torso.width) / 344;
      c.drawImage(
        src.neckSkin[view],
        top.width * 0.69 - w / 2,
        272,
        w,
        326 - 272 + fit.neckLayout.neckEnd,
      );
    } else if (neck) {
      const [u, v, w, h] = neck;
      const width = (w * torso.width) / rig.sprite.torso[2];
      const anchor = top.width * 0.69;
      const rise = 326 - 272 + Math.max(24, fit.collarTop ?? 0) + h;
      c.save();
      c.translate(anchor, 272);
      c.transform(1, 0, (-width * 0.28) / rise, 1, 0, 0);
      c.drawImage(atlas, u, v, w, h, -width / 2, 0, width, rise);
      c.restore();
    }
    hair();
  }
  const originX = top.width * (side ? 0.69 : 0.5) - torso.width / 2;
  if (!separate && fit.dressBody) {
    c.drawImage(torso, originX, 260, torso.width, 540);
  } else if (!separate) {
    if (side && src.independentNeck && fit.neckLayout) {
      const rise = src.neckRise + fit.neckLayout.outerY;
      const height = torso.height + rise;
      for (let row = 0; row < height; row++) {
        const v = Math.min(
          1,
          row /
            (rise +
              (src.shoulders?.y ?? fit.neckLayout.neckWidth) *
                (cal.posture ? 1 : 2)),
        );
        const dx = collarShift * (1 - v * v * (3 - 2 * v));
        c.drawImage(
          torso,
          0,
          (row * torso.height) / height,
          torso.width,
          torso.height / height,
          originX + dx,
          326 - rise + row,
          torso.width,
          1,
        );
      }
    } else c.drawImage(torso, originX, 326);
  }
  if (!side || fit.dressBody) hair();
  headwear(
    c,
    src,
    view,
    side ? top.width * 0.635 + skull : top.width * 0.5,
    60,
    303,
  );
  const result = canvas(1536, 1792),
    ctx = result.getContext("2d"),
    frames = [];
  for (const [i, tile] of [top, skin, leg, ...(tail ? [tail] : [])].entries()) {
    const k = Math.min(720 / tile.width, 834 / tile.height);
    const w = k * tile.width,
      h = k * tile.height,
      x = (i % 2) * 768 + (768 - w) / 2,
      y = Math.floor(i / 2) * 896 + (896 - h) / 2;
    ctx.drawImage(tile, x, y, w, h);
    frames.push([
      x / 1536,
      y / 1792,
      (x + w) / 1536,
      (y + h) / 1792,
      (x + w * (i === 2 ? axis / tile.width : 0.5)) / 1536,
      (y + h) / 1792,
    ]);
  }
  const uv = frames[1];
  const w = (uv[2] - uv[0]) * 1536,
    h = (uv[3] - uv[1]) * 1792;
  for (const [delta, tile] of [
    [-1, back],
    [1, front],
  ]) {
    const x = uv[0] * 1536 + delta * (w + 8);
    ctx.drawImage(tile, x, uv[1] * 1792, w, h);
    uv.push(x / 1536, uv[1], (x + w) / 1536, uv[3]);
  }
  uv.push(cuff.line, cuff.bottom, Number(cuff.long), cuff.thumb);
  if (!side) {
    frames[3]?.push(fit.tailDirection);
    frames[0].push(cal.shoulder, cal.stance, cal.tail);
  } else frames[0].push(cal.stagger, 0, 0);
  frames[0].push(cal.spread, cal.waist, fit.dressBody ? -26 : 0);
  if (side && cal.posture) {
    const { armX, armY, skull, scale } = cal.posture;
    if (armY != null) frames[0][11] = armY;
    frames[0].push(armX ?? null, 0, 0, skull, scale);
  }
  if (separate) {
    const gap = Math.floor(frames[2][0] * result.width) - 16;
    const width = Math.min(gap, torso.width),
      height = Math.round((width * torso.height) / torso.width);
    if (width < 120 || height > 880)
      throw Error("Insufficient garment atlas space");
    ctx.drawImage(torso, 8, 904, width, height);
    frames[0].push(
      8 / 1536,
      904 / 1792,
      (8 + width) / 1536,
      (904 + height) / 1792,
      fit.dressBody ? 260 : 326,
      fit.dressBody ? 540 : 474,
      torso.width,
    );
  }
  return { bytes: encoded(result), frames };
}
function fittedBack(src, fit, rig, cal) {
  const rect = rig.sprite.hairBack;
  if (!rect) return directional(src, 2, fit, null, rig, cal);
  const height = Math.max(
    350,
    Math.min(795, rect[5] + rect[3] - rig.sprite.head[5]),
  );
  const hair = src.rearHair[0],
    natural = (height * hair.width) / hair.height;
  const spread = Math.max(0.85, Math.min(1.18, (rect[2] * 0.83) / natural));
  return directional(
    src,
    2,
    fit,
    null,
    rig,
    { ...cal, height, spread, waist: 1 },
    true,
  );
}
async function fitSelection(base, fitting, bank, pages, fit) {
  const { changed, worn } = fitting;
  let { body, profile, rear } = fitting;
  let { rig, atlas } = worn;
  if (body && profile && rear && changed.every((s) => s === "shoes")) {
    const { shoes } = await sources({ shoes: bank.shoes }, pages);
    body = await dressFeet(body, shoes[0]);
    profile.bytes = await dressFeet(
      profile.bytes,
      shoes[1],
      profile.frames[2],
      true,
    );
    rear.bytes = await dressFeet(rear.bytes, shoes[2], rear.frames[2]);
  } else {
    const src = await sources(bank, pages);
    const front = await bindFront(base, src, fit, bank);
    rig = front.rig;
    rig.bounds = worn.rig.bounds;
    rig.wardrobe.contour = worn.rig.wardrobe?.contour;
    rig.wardrobe.standing = worn.rig.wardrobe?.standing;
    atlas = encoded(front.atlas);
    if (body && changed.includes("shoes"))
      body = await dressFeet(body, src.shoes[0]);
    const params = (s) => ({
      height: 690,
      spread: s?.frames[0][9] ?? 1,
      waist: s?.frames[0][10] ?? 1,
    });
    profile = directional(src, 1, fit, front.atlas, rig, {
      ...params(profile),
      stagger: profile?.frames[0][6] ?? 33,
    });
    rear = fittedBack(
      src,
      { ...fit, tailDirection: rear?.frames[3]?.[6] ?? 1 },
      rig,
      {
        ...params(rear),
        shoulder: rear?.frames[0][6] ?? 151,
        stance: rear?.frames[0][7] ?? 86,
        tail: rear?.frames[0][8] ?? 420,
      },
    );
  }
  return {
    body,
    profile,
    rear,
    files: {
      "dance.png": atlas,
      "dance.json": Buffer.from(JSON.stringify(rig)).toString("base64"),
    },
  };
}
export async function compileDressing({
  base,
  fitting,
  whole,
  bank,
  pages,
  fit,
  reference,
  design,
  contactSheet = false,
  neutral,
  repairLimit = defaultRepairLimit,
}) {
  if (fitting) return fitSelection(base, fitting, bank, pages, fit);
  const limit = Math.min(
    10,
    Math.max(
      0,
      Number.isInteger(repairLimit) ? repairLimit : defaultRepairLimit,
    ),
  );
  const refs = await readViews(reference);
  const targetViews = design
    ? await readViews({ bytes: pages[design.page], frames: design.frames })
    : refs;
  fit = { ...fit, tailDirection: refs[2].box.tail < -0.025 ? -1 : 1 };
  const measuredArm = design && armLandmarks(targetViews[0]);
  if (measuredArm && fit.sleeve && !fit.long) {
    const shoulder =
      base.rig.a.shoulderL[1] /
      (base.rig.sprite.shoeL[3] + base.rig.sprite.shoeL[5]);
    const projected =
      (((measuredArm.cuff - shoulder) / (measuredArm.tip - shoulder)) * 540) /
      400;
    if (Math.abs(projected - fit.sleeve) < 0.24)
      fit.sleeve = Math.min(0.96, Math.max(projected, fit.sleeve));
  }
  const src = await sources(bank, pages);
  const { rig, atlas, ctx, changed } = await bindFront(base, src, fit, bank);
  const standard = neutral ? await sources(neutral.bank, pages) : src;
  const frontRef = neutral
    ? await bindFront(base, standard, neutral.fit, neutral.bank)
    : { rig, atlas };
  const still = canvas(1024, 1536);
  const baseline = neutral
    ? { ...neutral.fit, tailDirection: fit.tailDirection }
    : fit;
  const results = [];
  let profile, rear, sideCal;
  if (whole?.stride) {
    const pair = await fitStride(whole.stride, targetViews, limit);
    [profile, rear] = pair.map((r) => r.sheet);
    results.push(...pair.map((r) => r.cal));
  } else {
    for (const [index, defaults] of [
      { height: 690, stagger: 33, spread: 1, waist: 1 },
      {
        height: 690,
        shoulder: 151,
        stance: 86,
        tail: 420,
        spread: 1,
        waist: 1,
      },
    ].entries()) {
      const isRear = index === 1;
      const target = refs[index + 1].box.body;
      const measure = async (cal) => {
        const sheet = directional(
          standard,
          index + 1,
          baseline,
          atlas,
          rig,
          cal,
        );
        const render = await renderSheet(sheet, isRear);
        return bounds(render(0, 0)).body;
      };
      results.push(
        await solveWidths(
          target,
          defaults,
          measure,
          (...args) => correctDirection(isRear, ...args),
          limit,
        ),
      );
    }
    const [baseSide, backCal] = results.map((r) => r.params);
    sideCal = { ...baseSide };
    if (limit && rig.a.neck) {
      const before = directional(src, 1, fit, atlas, rig, baseSide);
      const draw = await renderSheet(before, false);
      const posture = sidePosture(draw(0, 0), targetViews[1], rig, fit);
      if (posture) {
        sideCal.posture = posture;
        sideCal.height *= posture.scale;
      }
    }
    profile = directional(src, 1, fit, atlas, rig, sideCal);
    rear = fittedBack(src, fit, rig, backCal);
    if (src.bottom && Number.isFinite(fit.hem)) {
      const hem = rig.a.hipL[1] + fit.hem * (rig.a.kneeL[1] - rig.a.hipL[1]);
      for (const sheet of [profile, rear]) sheet.frames[2][6] = hem;
    }
  }
  const hairRect = rig.sprite.hairBack;
  const hairTile = hairRect && canvas(hairRect[2], hairRect[3]);
  if (hairTile)
    hairTile
      .getContext("2d")
      .drawImage(
        atlas,
        ...hairRect.slice(0, 4),
        0,
        0,
        hairTile.width,
        hairTile.height,
      );
  const originalReach = armLengthRatio(refs[0], rig);
  let armReach = originalReach;
  if (measuredArm && !whole?.stride) {
    const floor = rig.sprite.shoeL[3] + rig.sprite.shoeL[5];
    const tip = measuredArm.tip * floor;
    const a = rig.a;
    const upper = Math.hypot(
      a.elbowL[0] - a.shoulderL[0],
      a.elbowL[1] - a.shoulderL[1],
    );
    const lower = Math.hypot(
      a.wristL[0] - a.elbowL[0],
      a.wristL[1] - a.elbowL[1],
    );
    armReach = Math.min(
      1.12,
      Math.max(0.93, (tip - a.shoulderL[1]) / (upper + lower * 1.56)),
    );
    for (const [sheet, start] of [
      [profile, 410],
      [rear, 396],
    ]) {
      sheet.frames[1][18] = Math.min(575, Math.max(410, tip - start));
    }
  }
  function applyFront(cal, model = rig, context = ctx) {
    model.bounds.armReach = model === rig ? armReach : originalReach;
    model.bounds.armOffset = cal.arm;
    model.bounds.stanceOffset = cal.stance;
    if (hairTile) {
      const [u, v, w, h] = hairRect;
      context.clearRect(u, v, w, h);
      context.drawImage(
        hairTile,
        u + (w * (1 - cal.hair)) / 2,
        v,
        w * cal.hair,
        h * cal.hair,
      );
    }
  }
  const paintFront = (model, texture = atlas) => {
    const c = still.getContext("2d");
    c.clearRect(0, 0, 1024, 1536);
    drawDancer(
      c,
      model,
      texture,
      0,
      actionPose(model.a, "smile", 0, model.bounds, model.gestures),
    );
  };
  let frontCal;
  if (!whole?.stride) {
    const isolated = { ...frontRef.rig, sprite: { ...frontRef.rig.sprite } };
    delete isolated.sprite.tail;
    const target = [...refs[0].box.body];
    const stance = refs[0].box.stance;
    if (stance) target[3] = stance;
    frontCal = await solveWidths(
      target,
      { arm: 0, stance: 0, hair: 1 },
      (cal) => {
        applyFront(cal, isolated, frontRef.atlas.getContext("2d"));
        paintFront(isolated, frontRef.atlas);
        const measured = bounds(still);
        if (stance && measured.stance) measured.body[3] = measured.stance;
        return measured.body;
      },
      correctFront,
      limit,
    );
    frontCal.stance = !!stance;
    applyFront(frontCal.params, isolated, frontRef.atlas.getContext("2d"));
    paintFront(isolated, frontRef.atlas);
    const box = bounds(still);
    const contour = calibrateTorso(
      refs[0],
      isolated,
      frontRef.atlas,
      box,
      limit,
    );
    if (limit && contour.status === "unresolved")
      throw Error("服装辅助线胸腰轮廓未通过，已保留原有穿搭。");
    if (contour.status === "passed")
      frontCal.score = Math.max(frontCal.score, contour.score);
    rig.wardrobe.contour = contour.weights;
    if (neutral && bank.top.page !== neutral.bank.top.page && contour.weights) {
      const w = torsoWidths(rig, atlas, box);
      rig.wardrobe.contour = contour.weights.map((point, i) => {
        const ratio = contour.samples[i].width / w[i];
        if (src.bottom) {
          const fraction = [0.05, 0.38, 0.94, 0.96, 0.84, 0.42, 0][i];
          return {
            ...point,
            scale:
              point.scale *
              (1 + fraction * Math.min(0.32, Math.max(0, ratio - 1))),
          };
        }
        const ease = i < 4 ? Math.max(1, ratio) : Math.min(1, ratio * 1.04);
        return {
          ...point,
          scale: point.scale * Math.min(1.14, Math.max(0.88, ease)),
        };
      });
    }
    frontCal.contour = contour;
    if (design) {
      const previous = rig.wardrobe.contour;
      const measured = calibrateTorso(targetViews[0], rig, atlas, box, limit);
      if (measured.status === "passed") frontCal.contour = measured;
      else rig.wardrobe.contour = previous;
    }

    applyFront(frontCal.params);
    if (hairTile && frontCal.params.hair !== 1) changed.push("hairBack");
  }
  rig.actions = actions.map((clip) =>
    bakeClip(rig.a, clip, rig.bounds, rig.gestures),
  );
  let bytes = atlas.toBuffer("image/png");
  let preview, performer;
  if (whole) {
    const input = { base: { rig, atlas: bytes.toString("base64") }, ...whole };
    try {
      if (whole.stride) {
        const measure = async (p) => {
          rig.wardrobe.standing = p;
          if (hairTile) {
            const [u, v, w, h] = hairRect;
            ctx.clearRect(u, v, w, h);
            ctx.drawImage(
              hairTile,
              u + (w * (1 - p.hair)) / 2,
              v,
              w * p.hair,
              h,
            );
            bytes = atlas.toBuffer("image/png");
            input.base.atlas = bytes.toString("base64");
          }
          performer = await buildPreview(input);
          return bounds(performer.render(1, "relaxed", null, true)).body;
        };
        const target = [...targetViews[0].box.body];
        if (reference.portrait) {
          const original = await loadImage(
            Buffer.from(reference.portrait, "base64"),
          );
          const image = canvas(original.width, original.height);
          image.getContext("2d").drawImage(original, 0, 0);
          target[0] = bounds(image).body[0];
        }
        frontCal = await solveWidths(
          target,
          { chest: 1, hip: 1, stance: 0, hair: 1 },
          measure,
          (p, errors, delta) => {
            const clamp = (v, l, h) => Math.max(l, Math.min(h, v));
            return {
              chest: clamp(p.chest / (1 + errors[1] * 0.4), 0.95, 1.1),
              hip: clamp(p.hip / (1 + errors[2]), 0.86, 1.18),
              stance: clamp(p.stance - delta[3] * 700, -36, 55),
              hair: clamp(p.hair / (1 + errors[1]), 0.78, 1),
            };
          },
          limit,
        );
        await measure(frontCal.params);
      } else performer = await buildPreview(input);
      const c = still.getContext("2d");
      c.clearRect(0, 0, still.width, still.height);
      c.drawImage(performer.render(1, "relaxed", null, true), 0, 0);
      preview = await posturePreview(input, performer);
      rig.wardrobe.bodyMode = "whole";
    } catch (error) {
      throw Error("服装一体身体绑定失败：" + error.message);
    }
  } else {
    paintFront(rig);
    const audit = jointAudit(rig, atlas);
    if (audit.gaps.length)
      throw Error("服装与原关节接合不足：" + audit.gaps.join(","));
    rig.wardrobe.joints = audit.checked;
    preview = await poseSheet(
      structuredClone(rig),
      bytes,
      rig.lips ? await mouthViews(rig, bytes) : undefined,
    );
  }
  results.unshift(frontCal);
  rig.wardrobe.widthFit = results;
  const inspection = await viewAudit(
    targetViews,
    rig,
    atlas,
    still,
    profile,
    rear,
    performer,
  );
  if (!whole) {
    const closeup = torsoCloseup(
      targetViews[0],
      still,
      rig,
      atlas,
      bounds(still),
      frontCal.contour,
    );
    inspection.torso = closeup.image;
    inspection.compare[0].garmentWidths = closeup.actual;
  }
  inspection.compare[0].armReach = armReach;
  inspection.compare[0].measuredArm = measuredArm;
  inspection.compare[1].posture = sideCal?.posture;
  if (limit && results.some((r) => !r.passed)) {
    const reasons = results.flatMap((r, i) =>
      r.error.flatMap((e, j) =>
        Math.abs(e) > 0.05
          ? [
              ["正面", "侧面", "背面"][i] +
                ["头部", "肩部", "胯部", "小腿"][j] +
                Math.round(e * 100) +
                "%",
            ]
          : [],
      ),
    );
    throw Object.assign(
      Error("服装辅助线宽度偏差超限：" + reasons.join("、")),
      { inspection, results },
    );
  }
  if (contactSheet) {
    const panel = canvas(2210, 2030),
      g = panel.getContext("2d");
    g.fillStyle = "#1b2233";
    g.fillRect(0, 0, panel.width, panel.height);
    const show = async (encoded, x, y, w, h) =>
      g.drawImage(await loadImage(Buffer.from(encoded, "base64")), x, y, w, h);
    await show(inspection.torso ?? inspection.neck, 0, 0, 1160, 574);
    await show(inspection.guide, 0, 580, 1160, 443);
    await show(inspection.motion, 0, 1030, 1160, 564);
    await show(inspection.hands, 0, 1600, 1160, 411);
    g.drawImage(await loadImage(preview), 1160, 0, 1050, 1650);
    inspection.contact =
      "data:image/jpeg;base64," +
      panel.toBuffer("image/jpeg", 94).toString("base64");
  }
  rig.wardrobe.alignment = inspection.compare;
  return {
    inspection,
    portrait: encoded(still),
    preview: preview.toString("base64"),
    profile,
    rear,
    files: {
      "dance.png": bytes.toString("base64"),
      "dance.json": Buffer.from(JSON.stringify(rig)).toString("base64"),
      "poses.png": preview.toString("base64"),
      "layers/manifest.json": Buffer.from(
        JSON.stringify(rig.wardrobe),
      ).toString("base64"),
    },
  };
}

async function bindFront(base, src, fit, bank) {
  const rig = structuredClone(base.rig),
    a = rig.a;
  const atlas = canvas(2048, 2048),
    ctx = atlas.getContext("2d");
  ctx.drawImage(await loadImage(Buffer.from(base.atlas, "base64")), 0, 0);
  if (fit.neckLayout && bank.neckSkin) {
    src.independentNeck = true;
    const { neck, torso, skirt } = rig.sprite;
    const top = src.top[0],
      pic = top.getContext("2d").getImageData(0, 0, top.width, top.height).data;
    let exposed = 0,
      total = 0;
    for (let y = 0; y < top.height / 3; y++)
      for (let x = 0; x < top.width; x++) {
        const k = 4 * (y * top.width + x);
        if (pic[k + 3] < 128) continue;
        total++;
        if (
          pic[k] > pic[k + 1] &&
          pic[k + 1] > pic[k + 2] &&
          pic[k] > pic[k + 2] + 20
        )
          exposed++;
      }
    if (exposed < total * 0.05)
      src.shoulders = {
        width:
          344 *
          Math.min(
            1,
            (Math.abs(a.shoulderR[0] - a.shoulderL[0]) + neck[2] / 2) /
              torso[2],
          ),
        y:
          (((a.shoulderL[1] + a.shoulderR[1]) / 2 - torso[5]) * 474) /
          (skirt[5] + skirt[3] - torso[5]),
      };
    src.neckRise =
      (Math.max(0, torso[5] - neck[5]) * 474) /
      (skirt[5] + skirt[3] - torso[5]);
  }
  if (fit.neckLayout && !src.neckSkin) {
    const [u, v, w, h] = rig.sprite.neck;
    const tile = canvas(w, h);
    tile.getContext("2d").drawImage(atlas, u, v, w, h, 0, 0, w, h);
    src.neckSkin = [tile, tile, tile];
  }
  const changed = [];
  if (src.headwear) {
    const item = src.headwear[0];
    const [, , w, h, x, y] = rig.sprite.fringe;
    const head = rig.sprite.head;
    const scale = Math.min(w / item.width, head[3] / item.height);
    const width = item.width * scale,
      height = item.height * scale;
    const top = y + Math.max(0, h * 0.18 - Math.max(0, height - width * 0.51));
    for (const part of ["hairL", "hairR", "fringe"]) {
      if (!rig.sprite[part]) continue;
      const [u, v, sw, sh, sx, sy] = rig.sprite[part];
      const clipY = part !== "fringe" ? Math.max(sy, y + h - 3) : sy;
      if (clipY >= top + height) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(u, v + clipY - sy, sw, sy + sh - clipY);
      ctx.clip();
      ctx.drawImage(
        item,
        u + x + (w - width) / 2 - sx,
        v + top - sy,
        width,
        height,
      );
      ctx.restore();
      changed.push(part);
    }
  }
  const write = (name, paint) => {
    const rect = rig.sprite[name];
    if (!rect) return;
    const [u, v, w, h, l, t] = rect;
    ctx.save();
    ctx.clearRect(u, v, w, h);
    ctx.beginPath();
    ctx.rect(u, v, w, h);
    ctx.clip();
    ctx.translate(u - l, v - t);
    paint?.(ctx, l, t, w, h);
    ctx.restore();
    changed.push(name);
  };
  const { torso, arm, skin, front, back, cuff, leg, wrist } = buildView(
    src,
    0,
    fit,
  );
  const [, , tw, th, tx, ty] = rig.sprite.torso,
    [, , sw, sh, , sy] = rig.sprite.skirt;
  if (src.independentNeck) {
    const bridge = continuousNeck(src, 0, torso.width, fit.neckLayout);
    write("neck", (c, _l, t, _w, h) => {
      const scale = tw / torso.width;
      if (src.joinWidth) {
        const width = src.joinWidth * scale;
        c.beginPath();
        c.rect(tx + (tw - width) / 2, t, width, h);
        c.clip();
      }
      c.drawImage(
        bridge.image,
        tx + bridge.x * scale,
        ty + (bridge.y * (sy + sh - ty)) / torso.height,
        bridge.w * scale,
        (bridge.h * (sy + sh - ty)) / torso.height,
      );
    });
  }
  const baseY = ty,
    fullH = sy + sh - ty;
  for (const id of ["torso", "skirt"]) {
    write(id, (c, _l, t, w, h) => {
      for (let j = 0; j < h; j++) {
        const y = j + t - baseY;
        const k = Math.min(
          1,
          Math.max(0, (y - th * 0.62) / (fullH - th * 0.62)),
        );
        const width = tw + (sw - tw) * k;
        c.drawImage(
          torso,
          0,
          (y / fullH) * torso.height,
          torso.width,
          torso.height / fullH,
          tx + tw / 2 - Math.min(w, width) / 2,
          t + j,
          Math.min(w, width),
          1,
        );
      }
    });
  }
  write("accessory");
  for (const side of ["L", "R"]) {
    const sh = a["shoulder" + side],
      el = a["elbow" + side],
      wr = a["wrist" + side],
      hp = a["hip" + side],
      kn = a["knee" + side],
      an = a["ankle" + side];
    const limb = (id, p, q, tile, top, bottom, width, overlap) => {
      write(id + side, (c) => {
        const dx = q[0] - p[0],
          dy = q[1] - p[1],
          d = Math.hypot(dx, dy);
        c.translate(...p);
        c.rotate(-Math.atan2(dx, dy));
        c.scale(side === "R" ? 1 : -1, 1);
        c.drawImage(
          tile,
          0,
          top,
          tile.width,
          bottom - top,
          -width / 2,
          -overlap,
          width,
          d + 2 * overlap,
        );
      });
    };
    limb("upper", sh, el, arm, 0, 260, 124, 19);
    limb("fore", el, wr, arm, 215, 433, 116, 13);
    limb("shoulderCap", sh, el, arm, 0, 260, 124, 32);
    limb("elbowCap", el, wr, arm, 205, 433, 108, 27);
    for (const id of ["joint", "hipCap"]) write(id + side);
    const legWidth =
      fit.short || src.legs[0].width / src.legs[0].height < 0.32
        ? 164
        : Math.min(196, rig.sprite["thigh" + side][2] * 1.08);
    for (const [id, p, q, top, bottom] of [
      ["thigh", hp, kn, 0, 247],
      ["calf", kn, an, 247, 636],
    ]) {
      write(id + side, (c) => {
        const scale = (q[1] - p[1]) / (bottom - top);
        const shear = (q[0] - p[0]) / (bottom - top);
        c.transform(
          legWidth / 218,
          0,
          shear,
          scale,
          p[0] - legWidth / 2 - shear * top,
          p[1] - scale * top,
        );
        c.drawImage(leg, 0, 0, 218, 659, 0, 0, 218, 659);
      });
    }
    write("shoe" + side, (c, l, t, w, h) =>
      c.drawImage(src.shoes[0], l, t, w, h),
    );
  }
  const bottom =
    Math.max(
      ...Object.values(rig.sprite)
        .filter(Array.isArray)
        .map((r) => r[1] + r[3])
        .filter(Number.isFinite),
    ) + 4;
  if (bottom + Math.max(arm.height, torso.height) > 2048)
    throw Error("服装连续网格纹理空间不足");
  const strip = [4, bottom, arm.width, arm.height],
    blouse = [arm.width + 12, bottom, torso.width, torso.height],
    lining = [
      blouse[0] + torso.width + arm.width + 16,
      bottom,
      arm.width,
      arm.height,
    ],
    shell = [lining[0] + arm.width + 8, bottom, arm.width, arm.height];
  for (const [rect, tile] of [
    [strip, skin],
    [lining, back],
    [shell, front],
    [blouse, torso],
  ]) {
    ctx.clearRect(...rect);
    ctx.drawImage(tile, rect[0], rect[1]);
  }
  rig.wardrobe = {
    cuff,
    lining,
    shell,
    wrist,
    long: fit.long,
    strip,
    blouse,
    version: 4,
    parts: changed,
    silhouettes: changed,
    continuousLegs: true,
    hem: {
      ...hemFit(rig),
      drop:
        src.bottom && Number.isFinite(fit.hem)
          ? Math.max(
              0,
              a.hipL[1] + fit.hem * (a.kneeL[1] - a.hipL[1]) - sy - sh,
            )
          : sh * (src.bottom ? 0.69 : 0.19),
      flare: src.bottom ? 0.1 : 0.03,
    },
    layers: Object.keys(bank),
  };
  if (!fit.long) bindWrist(rig, ctx, skin, wrist, strip);
  rig.armFit = 1;
  return { rig, atlas, ctx, changed };
}
