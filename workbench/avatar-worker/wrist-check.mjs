import { createCanvas } from "@napi-rs/canvas";
import { wristProfile } from "../../src/modules/avatar/motion/gestures.mjs";
import {
  drawDancer,
  dancePose,
} from "../../src/modules/avatar/motion/dance.mjs";
import { sampleAction } from "../../src/modules/avatar/motion/actions.mjs";

export function wristCoverage(ctx, rig, atlas, pose, arm) {
  const { width } = rig.wristJoins[arm.side];
  const [u, v] = arm.wrist;
  const { width: w, height: h } = ctx.canvas;
  ctx.resetTransform();
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w / 2 - u, h / 2 - v);
  drawDancer(ctx, rig, atlas, 0, pose, arm);
  const [x, y] = arm.socket ?? arm.wrist;
  const angle = Math.atan2(y - arm.elbow[1], x - arm.elbow[0]) + Math.PI / 2;
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const r = Math.ceil(width * 0.48) + 2,
    sz = 2 * r + 1;
  const p = ctx.getImageData(
    Math.round(w / 2 + x - u) - r,
    Math.round(h / 2 + y - v) - r,
    sz,
    sz,
  ).data;
  let minAlpha = 255,
    gaps = 0;
  for (let j = -Math.floor(width * 0.23); j <= width * 0.23; j++) {
    for (let i = -Math.floor(width * 0.34); i <= width * 0.34; i++) {
      const dx = Math.round(i * cos - j * sin),
        dy = Math.round(i * sin + j * cos);
      const alpha = p[4 * ((r + dy) * sz + r + dx) + 3];
      minAlpha = Math.min(minAlpha, alpha);
      if (alpha < 225) gaps++;
    }
  }
  return { minAlpha, gaps };
}
export function checkWristJoins(rig, atlas) {
  const ctx = createCanvas(256, 256).getContext("2d");
  rig.wristJoins = Object.fromEntries(
    ["L", "R"].map((s) => [s, wristProfile(ctx, rig, atlas, s)]),
  );
  const samples = [...rig.actions, { id: "dance", fps: 30, duration: 16 }];
  for (const side of ["L", "R"]) {
    const profile = rig.wristJoins[side];
    for (let pass = 0; pass < 3; pass++) {
      let failed = 0,
        checked = 0,
        minimum = 255;
      for (const clip of samples) {
        const count = clip.frames?.length ?? clip.fps * clip.duration;
        for (let f = 0; f < count; f++) {
          const t = Math.min(clip.duration, f / clip.fps);
          const pose =
            clip.id === "dance"
              ? dancePose(rig.a, t)
              : sampleAction(rig, clip.id, t);
          const arm = pose.arms[side === "L" ? 0 : 1];
          const { minAlpha, gaps } = wristCoverage(ctx, rig, atlas, pose, arm);
          checked++;
          minimum = Math.min(minimum, minAlpha);
          if (gaps > 0) failed++;
        }
      }
      Object.assign(profile, { checked, failed, minimum, pass });
      if (!failed) break;
      if (pass < 2) profile.overlap += Math.ceil(profile.width * 0.18);
    }
  }
  return rig.wristJoins;
}
