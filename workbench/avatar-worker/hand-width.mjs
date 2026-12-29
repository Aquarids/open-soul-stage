import { createCanvas } from "@napi-rs/canvas";
const clamp = (v, l, h) => Math.min(h, Math.max(l, v));
const median = (values) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
function scan(ctx, x, y, w, h) {
  const data = ctx.getImageData(x, y, w, h).data;
  return Array.from({ length: h }, (_, j) => {
    let width = 0,
      run = 0,
      center = 0;
    for (let i = 0; i < w; i++) {
      run = data[(j * w + i) * 4 + 3] > 120 ? run + 1 : 0;
      if (run > width) {
        width = run;
        center = i - (run - 1) / 2;
      }
    }
    return { width, center };
  });
}
function openHand(rig, atlas, side) {
  const wr = rig.a["wrist" + side],
    el = rig.a["elbow" + side];
  const ctx = createCanvas(300, 300).getContext("2d");
  ctx.translate(150, 255);
  ctx.rotate(-Math.PI / 2 - Math.atan2(wr[1] - el[1], wr[0] - el[0]));
  for (const name of ["fore", "hand"]) {
    const [x, y, w, h, l, t] = rig.sprite[name + side];
    ctx.drawImage(atlas, x, y, w, h, l - wr[0], t - wr[1], w, h);
  }
  const rows = scan(ctx, 0, 0, 300, 300).slice(0, 255).reverse();
  const length = rows.findLastIndex((r) => r.width > 3);
  if (length < 40) return null;
  const range = (a, b) =>
    rows
      .slice(Math.round(a * length), Math.round(b * length))
      .map((v) => v.width)
      .filter((x) => x >= 8);
  const surface = ctx.getImageData(0, 0, 300, 300).data;
  const skin = [];
  for (let d = 14; d <= Math.min(36, length * 0.28); d++) {
    let n = 0;
    for (let x = 100; x < 200; x++) {
      const i = ((255 - d) * 300 + x) * 4;
      if (
        surface[i + 3] > 150 &&
        surface[i] > 96 &&
        surface[i] > surface[i + 1] + 10 &&
        surface[i] > surface[i + 2] + 9
      )
        n++;
    }
    if (n > 12) skin.push(n);
  }
  const wrist =
    skin.length >= 6
      ? median(skin)
      : median(
          range(0.14, 0.32)
            .sort((a, b) => a - b)
            .slice(0, 5),
        );
  const palm = median(range(0.32, 0.51));
  if (!wrist || !palm || palm < 0.96 * wrist || palm > 2.5 * wrist) return null;
  const pointAt = (f) => {
    const j = Math.round(length * f);
    return [
      median(
        rows
          .slice(j - 3, j + 4)
          .filter((r) => r.width > 2)
          .map((r) => r.center),
      ) - 150,
      -j,
    ];
  };
  rig.openHands[side] = { palm: pointAt(0.41), tip: pointAt(0.98) };
  return { wrist, palm, length };
}
export function fitHands(rig, atlas, adjust = {}) {
  rig.openHands = {};
  const references = ["L", "R"]
    .map((s) => openHand(rig, atlas, s))
    .filter(Boolean);
  if (!rig.sprite.paw || !rig.sprite.point) return;
  const span = rig.a.eyeR[0] - rig.a.eyeL[0];
  const base = { wrist: span * 0.44, palm: span * 0.7 };
  if (references.length) {
    for (const key of ["wrist", "palm"])
      base[key] =
        references.reduce((sum, v) => sum + v[key], 0) / references.length;
  }
  base.wrist = clamp(base.wrist, span * 0.28, span * 0.58);
  base.palm = clamp(base.palm, base.wrist * 1.2, base.wrist * 1.72);
  const target = {
    wrist: base.wrist * clamp(adjust.wrist ?? 1, 0.85, 1.15),
    palm: base.palm * clamp(adjust.palm ?? 1, 0.86, 1.14),
  };
  const checks = { base, target, measured: !!references.length };
  const ctx = atlas.getContext("2d");
  for (const id of ["paw", "point"]) {
    const [x, y, w, h] = rig.sprite[id],
      { wrist, tip } = rig.gestures[id];
    const rows = scan(ctx, x, y, w, h);
    const scale =
      (span *
        (id === "point" ? Math.hypot(0.14, 1.28) : Math.hypot(0.16, 0.95))) /
      Math.hypot(wrist[0] - tip[0], wrist[1] - tip[1]);
    const widths = rows
      .slice(Math.floor(h * 0.8), Math.floor(h * 0.92))
      .map((r) => r.width);
    const wristWidth = median(widths);
    const palmWidth = Math.max(...rows.map((r) => r.width));
    if (wristWidth < 4 || palmWidth < 6) throw Error("invalid part hand sheet");
    const palmScale = target.palm / (scale * palmWidth);
    const wristScale = target.wrist / (scale * wristWidth);
    const original = createCanvas(w, h);
    original.getContext("2d").drawImage(atlas, x, y, w, h, 0, 0, w, h);
    const width = Math.ceil(w * Math.max(1, wristScale, palmScale)) + 8;
    const canvas = createCanvas(width, h),
      c = canvas.getContext("2d");
    const x0 = width / 2;
    for (let j = 0; j < h; j++) {
      const t = clamp(
        (j / h - (id === "paw" ? 0.49 : 0.58)) / (id === "paw" ? 0.31 : 0.22),
        0,
        1,
      );
      const k = palmScale + (wristScale - palmScale) * t * t * (3 - 2 * t);
      c.drawImage(original, 0, j, w, 1, x0 - wrist[0] * k, j, w * k, 1);
    }
    const fitted = scan(c, 0, 0, width, h);
    const actual = median(
      fitted
        .slice(Math.floor(h * 0.8), Math.floor(h * 0.92))
        .map((r) => r.width),
    );
    const widest = Math.max(...fitted.map((r) => r.width));

    checks[id] = {
      wrist: actual * scale,
      palm: widest * scale,
      beforeWrist: wristWidth * scale,
      beforePalm: palmWidth * scale,
    };
    ctx.clearRect(x, y, w, h);
    ctx.drawImage(canvas, x, y, w, h);
    const ratio = w / width;
    const palmRow = Math.round(h * (id === "paw" ? 0.52 : 0.59));
    const palmCenter = median(
      fitted.slice(palmRow - 4, palmRow + 5).map((r) => r.center),
    );
    rig.gestures[id] = {
      palm: [palmCenter * ratio, palmRow],
      wrist: [x0 * ratio, wrist[1]],
      tip: [(x0 + (tip[0] - wrist[0]) * palmScale) * ratio, tip[1]],
      stretch: 1 / ratio,
    };
  }
  rig.handCheck = checks;
}
