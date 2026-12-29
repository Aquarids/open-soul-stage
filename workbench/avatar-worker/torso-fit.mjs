const clamp = (v, l, h) => Math.min(h, Math.max(l, v));
const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
export const levels = [0.35, 0.38, 0.41, 0.43, 0.46, 0.49, 0.51];
export function torsoReference({ canvas, box }) {
  const w = canvas.width,
    h = box.height,
    axis = Math.round(box.axis);
  const pixels = canvas
    .getContext("2d")
    .getImageData(0, 0, w, canvas.height).data;
  const lo = Math.round(0.038 * h),
    hi = Math.min(axis - 3, w - axis - 4, Math.round(0.115 * h));
  const start = Math.round(0.33 * h),
    end = Math.round(0.515 * h);
  if (hi <= lo + 4) return null;
  function trace(sign) {
    let prev = new Map();
    for (let j = start; j <= end; j++) {
      const row = new Map(),
        y = box.top + j;
      const pos = (x) => 4 * (y * w + axis + sign * x);
      const light = (x) => {
        const i = pos(x);
        return (
          ((0.3 * pixels[i] + 0.59 * pixels[i + 1] + 0.11 * pixels[i + 2]) *
            pixels[i + 3]) /
          255
        );
      };
      for (let x = lo; x <= hi; x++) {
        const d = Math.max(2, Math.round(h * 0.005)),
          left = pos(x - d),
          right = pos(x + d);
        const contrast = Math.hypot(
          ...[0, 1, 2, 3].map((k) => pixels[left + k] - pixels[right + k]),
        );
        const outline = Math.max(
          0,
          Math.min(light(x - d), light(x + d)) - light(x),
        );
        const prior = 0.057 + 0.034 * clamp((j / h - 0.365) / 0.145, 0, 1);
        const merit =
          (pixels[left + 3] < 100
            ? -3
            : Math.min(1, contrast / 140) * 0.55 + Math.min(1, outline / 64)) -
          0.25 * ((x / h - prior) / 0.018) ** 2;
        let score = prev.size ? -Infinity : 0,
          parent;
        for (let i = x - 2; i <= x + 2; i++) {
          const candidate = prev.get(i);
          if (!candidate) continue;
          const value = candidate.score - 0.14 * (x - i) ** 2;
          if (value > score) {
            score = value;
            parent = candidate;
          }
        }
        row.set(x, {
          x,
          score: score + merit,
          parent,
          edge: contrast > 42 || outline > 23,
        });
      }
      prev = row;
    }
    let best = [...prev.values()].sort((a, b) => b.score - a.score)[0];
    const path = [];
    for (; best; best = best.parent) path.unshift(best);
    return path;
  }
  const left = trace(-1),
    right = trace(1);
  return levels.map((t) => {
    const j = Math.round(t * h) - start;
    const strip = left.slice(j - 3, j + 4).map((l, k) => [l, right[j - 3 + k]]);
    const width = median(strip.map(([l, r]) => (l.x + r.x) / h));
    const reliable =
      strip.filter(
        ([l, r]) => l.edge && r.edge && Math.abs(l.x - r.x) < h * 0.022,
      ).length >= 3;
    return { t, width, reliable };
  });
}

import { createCanvas } from "@napi-rs/canvas";
import { drawConnected } from "../../src/modules/avatar/motion/connected.mjs";
import { actionPose } from "../../src/modules/avatar/motion/actions.mjs";
import { widthTolerance } from "./width-fit.mjs";

export function torsoWidths(rig, atlas, box) {
  const c = createCanvas(1024, 1536).getContext("2d");
  drawConnected(
    c,
    rig,
    atlas,
    actionPose(rig.a, "smile", 0, rig.bounds, rig.gestures),
  )("bodyOnly");
  return levels.map((t) => {
    const y = Math.round(box.top + t * box.height);
    const p = c.getImageData(0, y - 3, 1024, 7).data;
    const widths = [];
    for (let j = 0; j < 7; j++) {
      let l = 1024,
        r = 0;
      for (let x = 0; x < 1024; x++)
        if (p[4 * (j * 1024 + x) + 3] > 110) {
          l = Math.min(l, x);
          r = Math.max(r, x);
        }
      widths.push(Math.max(0, r - l + 1) / box.height);
    }
    return median(widths);
  });
}
export function calibrateTorso(ref, rig, atlas, box, limit) {
  const target = torsoReference(ref);
  if (!target || target.filter((q) => q.reliable).length < 4)
    return { status: "occluded", samples: [] };
  const weights = levels.map((t) => ({
    y: box.top + t * box.height,
    scale: 1,
  }));
  const before = torsoWidths(rig, atlas, box);
  let best;
  for (let attempt = 0; attempt <= limit; attempt++) {
    rig.wardrobe.contour = weights;
    const actual = attempt ? torsoWidths(rig, atlas, box) : before;
    const samples = target.map(({ t, width, reliable }, k) => ({
      t,
      width,
      reliable,
      actual: actual[k],
      before: before[k],
      error: actual[k] / width - 1,
    }));
    const score = Math.max(
      ...samples.filter((s) => s.reliable).map((s) => Math.abs(s.error)),
    );
    if (!best || score < best.score)
      best = { score, samples, attempt, weights: structuredClone(weights) };
    if (score <= widthTolerance) break;
    const offsets = samples.map((s) =>
      s.reliable ? Math.log(clamp(s.width / s.actual, 0.7, 1.45)) : 0,
    );
    for (let i = 0; i < weights.length; i++) {
      const shift =
        0.72 * offsets[i] +
        0.14 * (offsets[i - 1] ?? offsets[i]) +
        0.14 * (offsets[i + 1] ?? offsets[i]);
      weights[i].scale = clamp(weights[i].scale * Math.exp(shift), 0.77, 1.44);
    }
  }
  rig.wardrobe.contour = best.weights;
  return {
    ...best,
    status: best.score <= widthTolerance ? "passed" : "unresolved",
  };
}

export function armLengthRatio({ canvas, box }, rig) {
  const { width: w, height: h } = canvas,
    p = canvas.getContext("2d").getImageData(0, 0, w, h).data;
  const tips = [];
  for (const s of [-1, 1]) {
    let last = 0,
      n = 0;
    for (let t = 0.52; t < 0.65; t += 0.002) {
      const y = Math.round(box.top + t * box.height);
      let gap = false,
        ink = 0;
      for (let dx = 0.067; dx < 0.16; dx += 1 / box.height) {
        const x = Math.round(box.axis + s * dx * box.height);
        if (x < 0 || x >= w) break;
        if (p[4 * (y * w + x) + 3] < 90) gap = true;
        else if (gap) ink++;
      }
      if (ink >= 2 && ink < 0.054 * box.height) {
        n++;
        last = t;
      }
    }
    if (n >= 6) tips.push(last);
  }
  if (tips.length !== 2) return 1;
  const a = rig.a;
  const len = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const upper = len(a.shoulderL, a.elbowL),
    lower = len(a.elbowL, a.wristL);
  const floor = rig.sprite.shoeL[5] + rig.sprite.shoeL[3];
  const expected = Math.min(...tips) * floor - a.shoulderL[1];
  return clamp(expected / (0.978 * (upper + lower * 1.56)), 0.98, 1.12);
}

export function torsoCloseup(ref, front, rig, atlas, box, contour) {
  const layer = createCanvas(1024, 1536);
  drawConnected(
    layer.getContext("2d"),
    rig,
    atlas,
    actionPose(rig.a, "smile", 0, rig.bounds, rig.gestures),
  )("bodyOnly");
  const actual = torsoWidths(rig, atlas, box);
  const out = createCanvas(1200, 594),
    g = out.getContext("2d");
  const scale = 1260;
  for (const [i, source] of [ref.canvas, front, layer].entries()) {
    const b = i ? box : ref.box;
    const left = i * 400,
      x = left + 200,
      k = scale / b.height,
      y = 48 - scale * 0.215;
    g.save();
    g.beginPath();
    g.rect(left, 0, 400, 594);
    g.clip();
    g.fillStyle = i === 1 ? "#25334b" : "#182338";
    g.fillRect(left, 0, 400, 594);
    g.drawImage(
      source,
      x - b.axis * k,
      y - b.top * k,
      source.width * k,
      source.height * k,
    );
    g.fillStyle = "#162138";
    g.fillRect(left, 0, 400, 44);
    g.font = "bold 17px sans-serif";
    g.fillStyle = "#f8f2e6";
    g.fillText(
      ["REF / FRONT", "FIT / FRONT", "FIT / TORSO ONLY"][i],
      left + 18,
      30,
    );
    if (i === 2)
      for (const [index, s] of contour.samples.entries()) {
        const level = y + s.t * scale;
        for (const sign of [-1, 1]) {
          if (s.reliable) {
            g.fillStyle = "#ffbb68";
            g.fillRect(x + (sign * s.width * scale) / 2 - 2, level - 7, 4, 14);
          }
          g.fillStyle = "#60effd";
          g.fillRect(
            x + (sign * actual[index] * scale) / 2 - 4,
            level - 2,
            8,
            4,
          );
        }
      }
    g.font = "14px sans-serif";
    g.fillStyle = "#f8f2e6";
    if (i === 2)
      g.fillText("Gold: reference      Cyan: current garment", left + 20, 572);
    g.restore();
  }
  return { image: out.toBuffer("image/png").toString("base64"), actual };
}

export function armLandmarks({ canvas, box }) {
  const { width, height } = canvas;
  const data = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  const samples = [];
  for (
    let y = Math.floor(box.top + box.height * 0.35);
    y < box.top + box.height * 0.66;
    y++
  ) {
    const counts = [0, 0];
    for (let x = 0; x < width; x++) {
      const dist = (x - box.axis) / box.height;
      if (Math.abs(dist) < 0.062 || Math.abs(dist) > 0.22) continue;
      const k = (y * width + x) * 4;
      if (
        data[k + 3] > 128 &&
        data[k] > data[k + 1] &&
        data[k] - data[k + 2] > 16
      )
        counts[+(dist > 0)]++;
    }
    if (counts.every((n) => n > box.height * 0.006 && n < box.height * 0.065))
      samples.push((y - box.top) / box.height);
  }
  if (samples.length < box.height * 0.035) return;
  const tip = samples.at(-1);
  if (tip < 0.48 || tip > 0.64) return;
  let i = samples.length - 1;
  while (i > 0 && samples[i] - samples[i - 1] < 0.035) i--;
  if (tip - samples[i] < 0.035) return;
  return { tip, cuff: samples[i] };
}
