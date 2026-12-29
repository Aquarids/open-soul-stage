import { createDynamics } from "../../src/modules/avatar/motion/dynamics.mjs";
import { dancePose } from "../../src/modules/avatar/motion/dance.mjs";
import { sampleAction } from "../../src/modules/avatar/motion/actions.mjs";
export function inspectDynamics(rig) {
  const report = { frames: 0, parts: {} };
  for (const clip of [...rig.actions, { id: "dance", duration: 16, fps: 30 }]) {
    const sim = createDynamics(rig, { wind: 1.75 });
    const at =
      clip.id === "dance"
        ? (t) => dancePose(rig.a, t)
        : (t) => sampleAction(rig, clip.id, t);
    const count = clip.frames?.length ?? clip.fps * clip.duration;
    for (let f = 0; f < count; f++) {
      sim.sample(Math.min(f / clip.fps, clip.duration), at);
      report.frames++;
      for (const [id, p] of sim.parts) {
        const stats = (report.parts[id] ??= { minimumArea: 1, maxOffset: 0 });
        const rows = Math.max(6, Math.ceil(p.h / 21)),
          cols = Math.max(5, Math.ceil(p.w / 21));
        const w = p.w / cols,
          h = p.h / rows;
        const prev = Array.from({ length: cols + 1 }, () => [0, 0]);
        for (let j = 0; j <= rows; j++) {
          let left, aboveLeft;
          for (let i = 0; i <= cols; i++) {
            const pt = sim.offset(id, p.l + i * w, p.t + j * h);
            stats.maxOffset = Math.max(stats.maxOffset, Math.hypot(...pt));
            pt[0] += i * w;
            pt[1] += j * h;
            const above = prev[i];
            if (i && j) {
              const cross = (a, b, c) =>
                (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
              stats.minimumArea = Math.min(
                stats.minimumArea,
                cross(aboveLeft, above, left) / (w * h),
                cross(left, above, pt) / (w * h),
              );
            }
            prev[i] = left = pt;
            aboveLeft = above;
          }
        }
      }
    }
  }
  for (const stats of Object.values(report.parts)) {
    stats.enabled =
      Number.isFinite(stats.minimumArea) && stats.minimumArea > 0.12;
    stats.minimumArea = +stats.minimumArea.toFixed(3);
    stats.maxOffset = +stats.maxOffset.toFixed(2);
  }
  return report;
}
