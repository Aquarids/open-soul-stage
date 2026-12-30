import type { CustomClip } from "../../../../../src/modules/avatar/motion/custom.mjs";
import type { LivingTask } from "./community";
export function span(seconds: number) {
  const s = Math.ceil(seconds);
  if (s < 60) return s + " 秒";
  if (s < 3600) return Math.floor(s / 60) + " 分 " + (s % 60) + " 秒";
  return Math.floor(s / 3600) + " 小时 " + (Math.floor(s / 60) % 60) + " 分";
}
export function activityText(task: LivingTask) {
  if (task.paused) return "已暂停";
  if (!task.started) return "正在走近";
  if (task.estimating) return "正在估时";
  if (task.mode === "open") return "已进行 " + span(task.elapsedSeconds);
  return "还需约 " + span(task.remainingSeconds ?? 0);
}
type Pose = {
  left: number;
  right: number;
  tilt: number;
  nod: number;
  reach: number;
};
export function poseAt(kind: string, t: number): Pose {
  const a = Math.sin(3.5 * t),
    s = Math.sin(1.3 * t),
    slow = Math.sin(0.72 * t);
  const sip = (1 - Math.cos(1.22 * t)) * 0.5;
  switch (kind) {
    case "exercise":
      return {
        left: 0.83 + 0.66 * a,
        right: 0.83 - 0.66 * a,
        tilt: 0.058 * s,
        nod: 0.04 * slow,
        reach: 0.51,
      };
    case "drink":
      return {
        left: 0.18 + 0.07 * s,
        right: 0.34 + 1.8 * sip,
        tilt: 0.035 * s,
        nod: -0.14 * sip,
        reach: 0.9 * sip,
      };
    case "wash":
      return {
        left: 1.08 + 0.24 * a,
        right: 1.08 - 0.24 * a,
        tilt: 0.045 * s,
        nod: 0.16 + 0.06 * s,
        reach: 0.65,
      };
    case "cook":
      return {
        left: 0.67 + 0.09 * s,
        right: 0.88 + 0.27 * a,
        tilt: 0.045 * s,
        nod: 0.1 + 0.045 * a,
        reach: 0.48 + 0.1 * a,
      };
    case "prepare":
      return {
        left: 0.69 + 0.23 * s,
        right: 0.87 + 0.28 * slow,
        tilt: 0.04 * slow,
        nod: 0.09 + 0.05 * s,
        reach: 0.46 + 0.1 * s,
      };
    case "read":
      return {
        left: 0.87 + 0.04 * slow,
        right: 0.86 + 0.1 * Math.pow(sip, 6),
        tilt: 0.04 * slow,
        nod: 0.15 + 0.03 * s,
        reach: 0.57,
      };
    case "work":
      return {
        left: 0.77 + 0.06 * a,
        right: 0.85 - 0.1 * a,
        tilt: 0.03 * s,
        nod: 0.14 + 0.03 * slow,
        reach: 0.42 + 0.05 * s,
      };
    case "rest":
      return {
        left: 0.18 + 0.06 * slow,
        right: 0.2 - 0.04 * slow,
        tilt: 0.052 * slow,
        nod: -0.045 + 0.04 * slow,
        reach: 0.05,
      };
    default:
      return {
        left: 0.25 + 0.12 * s,
        right: 0.53 + 0.19 * a,
        tilt: 0.038 * slow,
        nod: 0.06 * s,
        reach: 0.22,
      };
  }
}
export function lifeClip(kind: string, t: number): CustomClip {
  const p = poseAt(kind, t);
  const frame = {
    head: p.tilt * 54,
    lean: p.tilt * 20,
    nod: p.nod * 3,
    upperL: p.left * 12,
    upperR: p.right * 11,
    foreL: -p.left * 50,
    foreR: -Math.min(112, p.right * 54),
    wristL: 8 * p.reach,
    wristR: 12 * p.reach,
    gazeY: -p.nod * 2,
  };
  return {
    kind: "action",
    duration: 1,
    frames: [
      { ...frame, t: 0 },
      { ...frame, t: 1 },
    ],
  };
}
