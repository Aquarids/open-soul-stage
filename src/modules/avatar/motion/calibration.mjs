import { legIK } from "./legs.mjs";
import { restPose } from "./rest.mjs";

export function correctionFactor(level = 0, mild, strong) {
  const x = Math.min(2, Math.max(0, level));
  return x <= 1 ? 1 + (mild - 1) * x : mild + (strong - mild) * (x - 1);
}
const limit = (v, n) => Math.max(-n, Math.min(n, v));
const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const wrap = (t) => Math.atan2(Math.sin(t), Math.cos(t));
const end = (origin, distance, rotation) => [
  origin[0] + distance * Math.cos(rotation),
  origin[1] + distance * Math.sin(rotation),
];
export function stabilize(rig, pose, fit) {
  if (!fit || !pose) return pose;
  const a = rig.a;
  if (fit.face) {
    const k = correctionFactor(fit.face, 0.72, 0.46);
    const span = a.eyeR[0] - a.eyeL[0];
    pose.headAngle =
      pose.lean + limit(wrap(pose.headAngle - pose.lean) * k, 0.14);
    if (pose.eyeShift)
      pose.eyeShift = pose.eyeShift.map((v, i) =>
        limit(v * k, span * (i ? 0.034 : 0.065)),
      );
    if (pose.expression)
      pose.expression.scowl = (pose.expression.scowl ?? 0) * k;
    const neutral = end(
      pose.waist,
      length(a.waist, a.neck),
      angle(a.waist, a.neck) + pose.lean,
    );
    pose.neck = pose.neck.map(
      (v, i) => neutral[i] + limit(v - neutral[i], span * 0.055) * k,
    );
  }
  if (fit.arms) {
    const rest = restPose(a, rig.bounds);
    const k = correctionFactor(fit.arms, 0.83, 0.62);
    for (const arm of pose.arms) {
      if (arm.gesture) continue;
      const s = arm.side,
        sh = a["shoulder" + s],
        el = a["elbow" + s],
        wr = a["wrist" + s];
      const base = angle(sh, rest[s].elbow) + pose.lean;
      const u =
        base + limit(wrap(angle(arm.shoulder, arm.elbow) - base) * k, 1.36);
      const v =
        u +
        limit(
          wrap(angle(arm.elbow, arm.wrist) - angle(arm.shoulder, arm.elbow)) *
            k,
          1.85,
        );
      const palm = wrap(arm.hand - angle(arm.elbow, arm.wrist) + angle(el, wr));
      arm.elbow = end(arm.shoulder, length(sh, el), u);
      arm.wrist = end(arm.elbow, length(el, wr), v);
      arm.hand = wrap(v - angle(el, wr) + limit(palm, 0.22));
    }
  }
  if (fit.legs) {
    for (const leg of pose.legs) {
      const s = leg.side,
        hip = a["hip" + s],
        kn = a["knee" + s],
        ank = a["ankle" + s];
      const upper = length(hip, kn),
        lower = length(kn, ank);
      if (length(leg.hip, leg.ankle) < 1) throw Error("Invalid leg");
      const bend = correctionFactor(fit.legs, 0.5, 0.18);
      Object.assign(
        leg,
        legIK(leg.hip, leg.ankle, upper, lower, s === "L" ? -1 : 1, 0, {
          depth: (leg.depth ?? 0) * bend,
          heading: 0,
        }),
      );
      leg.toe = limit(leg.toe, 0.12 * bend);
    }
  }
  return pose;
}
export function stabilizeFocus(next, fit) {
  if (!fit?.face) return;
  const k = correctionFactor(fit.face, 0.7, 0.4);
  next.pitch *= k;
  next.yaw *= k;
  next.roll *= k;
  for (const key of ["ParamEyeBallX", "ParamEyeBallY"])
    next.parameters[key] *= k;
}
