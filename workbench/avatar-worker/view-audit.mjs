import { bindSideShoulder } from "../../src/modules/avatar/motion/side-binding.mjs";
import { bandLabels, bandLocations, widthTolerance } from "./width-fit.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { rearRig, sideRig } from "../../src/modules/avatar/motion/profile.mjs";
import { paintMesh } from "../../src/modules/avatar/motion/raster.mjs";
import { sampleAction } from "../../src/modules/avatar/motion/actions.mjs";
import { drawDancer } from "../../src/modules/avatar/motion/dance.mjs";
import { idleArms } from "../../src/modules/avatar/motion/idle-arms.mjs";
import { restingArm } from "../../src/modules/avatar/motion/connected.mjs";

export function bounds(canvas) {
  const { width: w, height: h } = canvas,
    p = canvas.getContext("2d").getImageData(0, 0, w, h).data;
  let top = h,
    bottom = 0;
  const rows = [];
  for (let y = 0; y < h; y++) {
    let l = w,
      r = -1;
    for (let x = 0; x < w; x++)
      if (p[(y * w + x) * 4 + 3] > 100) {
        l = Math.min(l, x);
        r = x;
      }
    rows.push([l, r]);
    if (r - l >= 2) {
      top = Math.min(y, top);
      bottom = y;
    }
  }
  if (bottom - top < h * 0.6) throw Error("服装视图轮廓不完整");
  const height = bottom - top,
    at = (t) => rows[Math.round(top + t * height)];
  const mid = (t) => {
    const [a, b] = at(t);
    return (a + b) * 0.5;
  };
  const axis = mid(0.84);
  const band = (l, r) => {
    let count = 0;
    for (let i = l; i <= r; i++) {
      const [a, b] = at(i / 100);
      count += Math.max(0, b - a);
    }
    return count / ((r - l + 1) * height);
  };
  const tail =
    Array.from({ length: 17 }, (_, i) => mid(0.55 + i / 100) - axis).sort(
      (a, b) => a - b,
    )[8] / height;
  const median = (lo, hi) => {
    const ws = [];
    for (let j = lo; j <= hi; j++) {
      const [l, r] = at(j / 100);
      if (r > l) ws.push((r - l) / height);
    }
    return ws.sort((x, y) => x - y)[Math.floor(ws.length / 2)] ?? 0;
  };
  const centers = [];
  for (let j = 79; j <= 85; j++) {
    const y = Math.round(top + (j * height) / 100);
    const spans = [];
    let begin = -1;
    for (let x = 0; x <= w; x++) {
      const solid = x < w && p[(y * w + x) * 4 + 3] > 100;
      if (solid && begin < 0) begin = x;
      if (!solid && begin >= 0) {
        if (x - begin > 0.02 * height) spans.push((begin + x) / 2);
        begin = -1;
      }
    }
    if (spans.length === 2) centers.push((spans[1] - spans[0]) / height);
  }
  const stance =
    centers.length >= 4
      ? centers.sort((a, b) => a - b)[Math.floor(centers.length / 2)]
      : null;
  return {
    stance,
    body: [band(6, 17), band(24, 35), median(51, 53), median(79, 85)],
    top,
    bottom,
    height,
    axis,
    at,
    tail,
    widths: [band(6, 17), band(24, 35), band(46, 53), band(74, 84)],
  };
}

export async function readViews(ref) {
  const image = await loadImage(Buffer.from(ref.bytes, "base64"));
  return ref.frames.slice(0, 3).map(([l, t, r, b]) => {
    const w = (r - l) * image.width,
      h = (b - t) * image.height;
    const canvas = createCanvas(Math.ceil(w), Math.ceil(h));
    canvas
      .getContext("2d")
      .drawImage(image, l * image.width, t * image.height, w, h, 0, 0, w, h);
    return { canvas, box: bounds(canvas) };
  });
}
export async function renderSheet(sheet, rear) {
  const tex = await loadImage(Buffer.from(sheet.bytes, "base64"));
  const c = createCanvas(tex.width, tex.height).getContext("2d");
  c.drawImage(tex, 0, 0);
  const source = c.getImageData(0, 0, tex.width, tex.height).data;
  if (!rear)
    bindSideShoulder(
      { width: tex.width, height: tex.height, data: source },
      sheet.frames,
    );
  const rig = (rear ? rearRig : sideRig)({
    frames: sheet.frames,
    aspect: tex.width / tex.height,
  });
  return (phase, strength) => {
    const out = createCanvas(1024, 1536),
      ctx = out.getContext("2d"),
      buffer = ctx.createImageData(1024, 1536);
    for (const m of rig(phase, strength, 1, 0))
      paintMesh(
        buffer.data,
        1024,
        1536,
        source,
        tex.width,
        tex.height,
        m,
        512,
        1480,
        1,
      );
    ctx.putImageData(buffer, 0, 0);
    return out;
  };
}
export function bentPose(rig, time) {
  const pose = sampleAction(rig, "smile", 0),
    motion = idleArms(rig)(time, { yaw: 0, parameters: {} });
  pose.arms = ["L", "R"].map((side) => restingArm(rig, side, motion));
  return pose;
}
export async function viewAudit(
  refs,
  rig,
  atlas,
  front,
  side,
  rear,
  performer,
) {
  const profile = await renderSheet(side, false),
    back = await renderSheet(rear, true);
  const views = [front, profile(0, 0), back(0, 0)];
  const guide = createCanvas(1728, 660),
    g = guide.getContext("2d");
  const compare = [],
    names = ["FRONT", "SIDE", "BACK"];
  const a = rig.a,
    base = bounds(front);
  const lines = [
    base.top,
    a.eyeL[1],
    a.shoulderL[1],
    a.waist[1],
    a.hipL[1],
    a.kneeL[1],
    a.ankleL[1],
    base.bottom,
  ].map((y) => (y - base.top) / base.height);
  for (let i = 0; i < 3; i++) {
    const actual = bounds(views[i]),
      ref = refs[i];
    const fit = rig.wardrobe.widthFit[i];
    const errors = actual.widths.map(
      (w, k) => Math.round((w - ref.box.widths[k]) * 1000) / 1000,
    );
    const overlap =
      Array.from({ length: 96 }, (_, j) => {
        const y = (j + 2) / 100;
        const seg = (b) => b.at(y).map((x) => (x - b.axis) / b.height);
        const [a, b] = seg(actual),
          [l, r] = seg(ref.box);
        return (
          Math.max(0, Math.min(b, r) - Math.max(a, l)) /
          Math.max(0.001, Math.max(b, r) - Math.min(a, l))
        );
      }).reduce((a, b) => a + b) / 96;
    compare.push({
      view: names[i],
      widthCheck: rig.wardrobe.widthFit[i],
      overlap: +overlap.toFixed(3),
      widthDelta: errors,
      tail: actual.tail,
      referenceTail: ref.box.tail,
    });
    if (overlap < 0.4 || Math.abs(errors[0]) > 0.15)
      throw Error("服装比例偏离参考：" + names[i]);
    for (const [j, { canvas, box }] of [
      ref,
      { canvas: views[i], box: actual },
    ].entries()) {
      const left = (2 * i + j) * 288,
        axis = left + 144 + (i === 1 ? 19 : 0),
        scale = 524 / box.height;
      g.save();
      g.beginPath();
      g.rect(left, 0, 288, 660);
      g.clip();
      g.fillStyle = j ? "#273449" : "#1a2436";
      g.fillRect(left, 0, 288, 660);
      g.drawImage(
        canvas,
        axis - box.axis * scale,
        60 - box.top * scale,
        canvas.width * scale,
        canvas.height * scale,
      );
      g.strokeStyle = "#72e2efa6";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(axis, 46);
      g.lineTo(axis, 602);
      g.stroke();
      for (const [k, t] of lines.entries()) {
        const y = 60 + t * 524;
        g.strokeStyle = k === 0 || k === 7 ? "#ffcf92cc" : "#8ae8e78c";
        g.setLineDash(k === 0 || k === 7 ? [] : [5, 5]);
        g.beginPath();
        g.moveTo(left, y);
        g.lineTo(left + 288, y);
        g.stroke();
        const [l, r] = box.at(t);
        g.fillStyle = "#ffd398";
        for (const x of [l, r])
          g.fillRect(axis + (x - box.axis) * scale - 2, y - 2, 4, 4);
      }
      for (const [k, t] of bandLocations.entries()) {
        const y = 60 + t * 524;
        const w = 524 * (j ? fit.actual : fit.ref)[k];
        g.strokeStyle =
          Math.abs(fit.error[k]) > widthTolerance ? "#ff927d" : "#86ecb4";
        g.setLineDash([]);
        g.beginPath();
        for (const sign of [-1, 1]) {
          const x = axis + (sign * w) / 2;
          g.moveTo(x, y - 5);
          g.lineTo(x, y + 5);
          g.moveTo(x, y);
          g.lineTo(x - sign * 10, y);
        }
        g.stroke();
      }
      if (i === 0 && fit.contour) {
        g.setLineDash([]);
        for (const sample of fit.contour.samples) {
          if (!sample.reliable) continue;
          const y = 60 + sample.t * 524;
          g.fillStyle =
            Math.abs(sample.error) > widthTolerance ? "#ff9077" : "#ffc06a";
          for (const sign of [-1, 1])
            g.fillRect(
              axis + sign * (j ? sample.actual : sample.width) * 262 - 2,
              y - 1,
              4,
              3,
            );
        }
      }
      g.font = "bold 16px sans-serif";
      g.fillStyle = "#f2f6ff";
      g.fillText(names[i] + (j ? "   /   FIT" : "   /   REF"), left + 17, 30);
      g.font = "12px sans-serif";
      for (let k = 0; k < 4; k++) {
        const x = left + 13 + (k % 2) * 136,
          y = 616 + 20 * Math.floor(k / 2);
        g.fillStyle =
          Math.abs(fit.error[k]) > widthTolerance ? "#ff927d" : "#86ecb4";
        const label = k === 3 && fit.stance ? "Stance" : bandLabels[k];
        g.fillText(
          label +
            " " +
            (j
              ? (fit.error[k] * 100).toFixed(1) + "%"
              : Math.round(fit.ref[k] * 524) + " px"),
          x,
          y,
        );
      }
      g.fillStyle = "#f2f6ff";
      g.font = "12px sans-serif";
      g.fillText(
        i === 0
          ? j
            ? fit.contour?.status === "passed"
              ? "REF torso max error " +
                (fit.contour.score * 100).toFixed(1) +
                "%"
              : "Torso: visual review required"
            : "Torso / estimated outline"
          : j
            ? "Silhouette " + Math.round(100 * overlap) + "%"
            : "Reference",
        left + 17,
        654,
      );
      g.restore();
    }
  }
  const neck = createCanvas(1200, 360);
  const crop = neck.getContext("2d");
  crop.fillStyle = "#263247";
  crop.fillRect(0, 0, 1200, 360);
  function inspectNeck(img, column) {
    const b = bounds(img);
    const span = b.height / 5;
    crop.drawImage(
      img,
      b.axis - span / 2,
      b.top + span / 2,
      span,
      span * 0.9,
      column * 400,
      0,
      400,
      360,
    );
  }
  inspectNeck(views[0], 0);
  inspectNeck(views[1], 1);
  const motion = createCanvas(1440, 700),
    c = motion.getContext("2d");
  c.fillStyle = "#263247";
  c.fillRect(0, 0, 1440, 700);
  for (const [j, t] of [2900, 9300].entries()) {
    performer?.reset();
    const still = performer
      ? performer.render(t / 1000, j ? "think" : "listen", null, true)
      : createCanvas(1024, 1536);
    if (!performer)
      drawDancer(still.getContext("2d"), rig, atlas, 0, bentPose(rig, t));
    if (j === 0) inspectNeck(still, 2);
    c.drawImage(still, 0, 238, 1024, 802, j * 720, 0, 720, 564);
  }
  for (let i = 0; i < 4; i++)
    for (const [j, draw] of [profile, back].entries()) {
      c.drawImage(
        draw(i / 4, 1),
        0,
        700,
        1024,
        836,
        (i * 2 + j) * 180,
        552,
        180,
        147,
      );
    }
  const hands = createCanvas(1440, 510),
    panel = hands.getContext("2d");
  panel.fillStyle = "#243147";
  panel.fillRect(0, 0, 1440, 510);
  for (const [i, img] of views.entries()) {
    const b = bounds(img),
      k = 1.08;
    panel.save();
    panel.beginPath();
    panel.rect(i * 480, 0, 480, 510);
    panel.clip();
    panel.drawImage(
      img,
      i * 480 + 240 - b.axis * k,
      27 - (b.top + b.height * 0.33) * k,
      img.width * k,
      img.height * k,
    );
    panel.restore();
  }
  return {
    neck: neck.toBuffer("image/png").toString("base64"),
    hands: hands.toBuffer("image/png").toString("base64"),
    compare,
    guide: guide.toBuffer("image/png").toString("base64"),
    motion: motion.toBuffer("image/png").toString("base64"),
  };
}
