import { drawConnected } from "../../src/modules/avatar/motion/connected.mjs";
import { bentPose } from "./view-audit.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { sampleAction } from "../../src/modules/avatar/motion/actions.mjs";
import { drawDancer } from "../../src/modules/avatar/motion/dance.mjs";
export function jointAudit(rig, texture) {
  const isolated = { ...rig, sprite: { ...rig.sprite } };
  for (const key of ["hairBack", "tail", "hairL", "hairR", "fringe"])
    delete isolated.sprite[key];
  const c = createCanvas(512, 768).getContext("2d");
  let checked = 0;
  const gaps = [];
  for (const [name, t] of [
    ["idle", 2900],
    ["idle", 9300],
    ["idle", 15500],
    ["smile", 0],
    ["walk", 0.8],
    ["walk", 1.4],
    ["jump", 0.8],
    ["cute", 1.15],
    ["hush", 1.4],
  ]) {
    const pose =
      name === "idle" ? bentPose(isolated, t) : sampleAction(isolated, name, t);
    c.resetTransform();
    c.clearRect(0, 0, 512, 768);
    c.scale(0.5, 0.5);
    drawDancer(c, isolated, texture, t, pose);
    const { data } = c.getImageData(0, 0, 512, 768);
    function probe(joint, p, q) {
      const angle = Math.atan2(q[1] - p[1], q[0] - p[0]),
        u = Math.cos(angle),
        v = Math.sin(angle);
      let run = 0,
        longest = 0;
      for (let d = -14; d <= 14; d += 2) {
        let covered = 0;
        for (let normal = -6; normal <= 6; normal += 2) {
          const x = Math.round((p[0] + d * u - normal * v) / 2),
            y = Math.round((p[1] + d * v + normal * u) / 2);
          if (data[4 * (y * 512 + x) + 3] > 128) covered++;
        }
        run = covered >= 3 ? 0 : run + 1;
        longest = Math.max(longest, run);
      }
      checked++;
      if (longest >= 3) gaps.push(name + ":" + joint + " " + longest * 2);
    }
    if (pose.neck) probe("neck", pose.neck, pose.waist);
    for (const arm of pose.arms) {
      probe("shoulder" + arm.side, arm.shoulder, arm.elbow);
      probe("elbow" + arm.side, arm.elbow, arm.wrist);
      if (!arm.gesture) probe("wrist" + arm.side, arm.wrist, arm.elbow);
      if (name === "idle") {
        const layer = createCanvas(512, 768).getContext("2d");
        layer.scale(0.5, 0.5);
        drawConnected(layer, isolated, texture, pose)("fore" + arm.side);
        const edge = layer.getImageData(0, 0, 512, 768).data;
        const [x, y] = arm.elbow;
        const vectors = [arm.shoulder, arm.wrist].map(([u, v]) =>
          Math.atan2(v - y, u - x),
        );
        const turn = Math.atan2(
          Math.sin(vectors[1] - vectors[0]),
          Math.cos(vectors[1] - vectors[0]),
        );
        const center = vectors[0] + turn / 2 + Math.PI;
        let last;
        for (let i = -5; i <= 5; i++) {
          const angle = center + i * 0.105;
          let r = 0;
          for (; r < 85; r += 2) {
            const col = Math.round((x + r * Math.cos(angle)) * 0.5),
              row = Math.round((y + r * Math.sin(angle)) * 0.5);
            if (edge[(row * 512 + col) * 4 + 3] < 110) break;
          }
          if (r < 8 || (last != null && Math.abs(r - last) > 22))
            gaps.push("肘部轮廓" + arm.side + " " + t + " " + last + "-" + r);
          last = r;
        }
      }
    }
    for (const leg of pose.legs) {
      probe("hip" + leg.side, leg.hip, leg.knee);
      probe("knee" + leg.side, leg.knee, leg.ankle);
      probe("ankle" + leg.side, leg.ankle, leg.knee);
    }
  }
  return { checked, gaps };
}
