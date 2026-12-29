import { strideClock } from "./stride.mjs";
import { faceFrame, solveGesture, drawGuides } from "./skeleton.mjs";
import { restPose } from "./rest.mjs";
import { legIK, fitSupport } from "./legs.mjs";
import { drawDancer } from "./dance.mjs";
export const actions = [
  { id: "cute", label: "卖萌", duration: 2.6, peak: 1.15 },
  { id: "smile", label: "微笑", duration: 2.4, peak: 1.2 },
  { id: "wink", label: "媚眼", duration: 1.9, peak: 0.9 },
  { id: "hush", label: "嘘", duration: 2.8, peak: 1.4 },
  { id: "walk", label: "走路", duration: 4, peak: 1 },
  { id: "jump", label: "跳跃", duration: 1.65, peak: 0.8 },
];
const { sin, cos, PI, hypot, max, min } = Math;
const unit = (t) => max(0, min(1, t));
const smooth = (t) => unit(t) ** 2 * (3 - 2 * unit(t));
const dist = ([x, y], [u, v]) => hypot(u - x, v - y);

function move([x, y], [u, v], [tx, ty], a) {
  return [
    tx + (x - u) * cos(a) - (y - v) * sin(a),
    ty + (x - u) * sin(a) + (y - v) * cos(a),
  ];
}
export function actionPose(a, id, time, bounds, gestures, travel = 0) {
  const rest = restPose(a, bounds);
  const def = actions.find((v) => v.id === id);
  const clock = strideClock(time);
  const lateral = id === "walk" && !!travel;
  const gaitTime = lateral ? clock.u * def.duration : time;
  const t = unit(gaitTime / def.duration),
    k = smooth(t / 0.27) * smooth((1 - t) / 0.26);
  const walk = id === "walk",
    jump = id === "jump",
    cute = id === "cute",
    wink = id === "wink",
    hush = id === "hush";
  const phase = gaitTime * 2 * PI * (walk ? 0.75 : 1);
  const effort = walk
    ? smooth(gaitTime / 0.55) * smooth((def.duration - gaitTime) / 0.55)
    : 0;

  const heading = Math.sign(travel);
  const turn = heading * clock.shoulders;
  const hips = heading * clock.hips;
  const faceTurn = heading * clock.head;
  const transfer = sin(phase + 0.22) * effort * (heading || 1);
  const armSwing = -cos(phase) * effort;
  const sway = Math.min(32, (a.hipR[0] - a.hipL[0]) * 0.2);
  const bob = effort * (5 + 6 * cos(2 * phase - 0.36));
  const airborne = jump ? unit((t - 0.28) / 0.44) : 0,
    lift = 4 * airborne * (1 - airborne) * 148;
  const bend = jump
    ? 65 *
      (Math.exp(-(((t - 0.2) / 0.072) ** 2)) +
        Math.exp(-(((t - 0.79) / 0.065) ** 2)))
    : 0;
  const lean =
    transfer * 0.012 +
    turn * 0.037 +
    (cute ? 0.045 * sin(phase) : wink ? -0.06 : hush ? 0.028 : 0) * k;
  const headAngle =
    lean +
    (walk ? -0.018 * turn : 0) +
    (cute ? 0.12 * cos(phase) : wink ? -0.12 : hush ? 0.07 : 0.035) * k;
  const swing = -lean * 0.72 + (walk ? 0.013 * sin(phase - 0.5) * effort : 0);
  const legs = ["L", "R"].map((side, i) => {
    const hp = a["hip" + side],
      kn = a["knee" + side],
      an = a["ankle" + side],
      s = i ? 1 : -1;
    let stride = max(0, (s * sin(phase) - 0.18) / 0.82) ** 1.65 * effort;
    let footX = rest[side].ankle[0] + s * (stride * 2 + lift * 0.1);
    if (walk && travel) {
      const beat = 6 * t,
        offset = s === heading ? 0 : 1;
      const index = Math.floor((beat - offset) / 2) * 2 + offset;
      const phaseInStep = unit((beat - index - 0.07) / 0.86);
      const clearance = Math.min(
        0.042,
        ((rest.R.ankle[0] - rest.L.ankle[0]) * 0.095) / Math.abs(travel),
      );
      const landing = (n) =>
        n < 0
          ? 0
          : n >= 4
            ? 1
            : (n < 2 ? 0.25 : 0.75) + (n % 2 ? clearance : 0);
      const from = landing(index - 2),
        to = landing(index);
      const worldStep = from + (to - from) * smooth(phaseInStep);
      footX = rest[side].ankle[0] + travel * (worldStep - smooth(t));
      stride =
        index < 0 || index > 5 || phaseInStep === 1
          ? 0
          : Math.sin(Math.PI * phaseInStep) ** 2;
    }
    const raise = lift + stride * min(travel ? 34 : 46, dist(hp, an) * 0.066);
    const ankle = [footX, an[1] - raise];
    return {
      side,
      upper: dist(hp, kn),
      lower: dist(kn, an),
      offset: [
        (hp[0] - a.waist[0]) * (1 - 0.025 * Math.abs(hips)),
        hp[1] - a.waist[1],
      ],
      ankle,
      weight: walk ? 1 : 1 - stride * 0.64,
      raise,
      toe: s * (stride * 0.035 + lift * 0.001) - heading * stride * 0.12,
      depth: walk ? stride * cos(phase) * s : 0,
    };
  });
  const waist = fitSupport(
    [
      a.waist[0] - sway * transfer,
      a.waist[1] + bend - lift + bob + (cute ? 8 * sin(phase * 2) * k : 0),
    ],
    legs,
  );
  for (const [i, leg] of legs.entries()) {
    leg.hip = leg.offset.map((v, j) => v + waist[j]);
    Object.assign(
      leg,
      legIK(
        leg.hip,
        leg.ankle,
        leg.upper,
        leg.lower,
        i ? 1 : -1,
        unit(leg.raise / 80),
        walk ? { depth: leg.depth, heading: hips } : null,
      ),
    );
  }
  const neck = move(a.neck, a.waist, waist, lean),
    mouth = move(a.mouth, a.neck, neck, headAngle);
  const face = faceFrame(a, neck, headAngle);
  const arms = ["L", "R"].map((side, i) => {
    const s = i ? 1 : -1,
      sh = a["shoulder" + side],
      el = a["elbow" + side],
      wr = a["wrist" + side];
    const shoulder = move(
        [sh[0] - (sh[0] - a.waist[0]) * Math.abs(turn) * 0.035, sh[1]],
        a.waist,
        waist,
        lean,
      ),
      upper = dist(sh, el) * (bounds?.armReach ?? 1),
      lower = dist(el, wr) * (bounds?.armReach ?? 1);

    const pointing = hush && i === 1;
    const cheek = cute || (wink && i === 0);
    if (cheek || pointing)
      return solveGesture({
        anchors: gestures?.[pointing ? "point" : "paw"],
        face,
        shoulder,
        upper,
        lower,
        side,
        pointing,
        k,
        phase,
        bindAngle: Math.atan2(wr[1] - el[1], wr[0] - el[0]),
      });
    const swingArm = s * armSwing;
    const rotation = jump
      ? -s * 1.48 * smooth(lift / 148)
      : walk
        ? swingArm * 0.18 - s * 0.036 * effort
        : -s * 0.035 * k;
    const fore =
      rest[side].foreRotation +
      rotation +
      (walk
        ? -s * 0.055 * cos(phase - 0.38) * effort +
          s * 0.18 * effort -
          turn * 0.19
        : 0);
    const extended = (start, end) =>
      start.map((v, k) => v + (end[k] - v) * (bounds?.armReach ?? 1));
    const elbow = move(
      extended(sh, el),
      sh,
      shoulder,
      rotation + rest[side].rotation,
    );
    const wrist = move(extended(el, wr), el, elbow, fore);
    return {
      side,
      shoulder,
      elbow,
      wrist,
      hand: fore + (walk ? s * 0.075 * sin(phase - 0.6) * effort : 0),
    };
  });
  return {
    waist,
    turn,
    hips,
    faceTurn,
    gazeTurn: heading * clock.look,
    armBlend: lateral ? 1 - clock.shoulders : 0,
    neck,
    lean,
    headAngle,
    swing,
    arms,
    legs,
    lift,
    b: time * 2,
    expression: {
      smile: hush || walk ? 0 : k,
      wink: wink ? k : 0,
      cute: cute ? k : 0,
      hush: hush ? k : 0,
    },
    mouth,
    face,
  };
}
function joints(pose) {
  return [
    ...pose.arms.flatMap((arm) => [...arm.elbow, ...arm.wrist, arm.hand]),
    ...pose.legs.flatMap((leg) => [...leg.knee, ...leg.ankle, leg.toe]),
  ];
}
export function bakeClip(a, clip, bounds, gestures) {
  const frames = [];
  for (let i = 0; i <= Math.ceil(clip.duration * 30); i++) {
    const values = joints(actionPose(a, clip.id, i / 30, bounds, gestures));
    if (!values.every(Number.isFinite)) throw Error("invalid part pose");
    frames.push(values.map((x) => Math.round(1000 * x) / 1000));
  }
  return { ...clip, fps: 30, frames };
}
export function sampleAction(rig, id, time) {
  const pose = actionPose(rig.a, id, time, rig.bounds, rig.gestures);
  const clip =
    Array.isArray(rig.actions) && rig.actions.find((item) => item?.id === id);
  if (
    id !== "walk" &&
    rig.restVersion === 4 &&
    clip?.fps === 30 &&
    Array.isArray(clip.frames)
  ) {
    const sample = Math.max(0, time * 30),
      left = Math.floor(sample),
      u = sample - left;
    const start = clip.frames[left],
      end = clip.frames[left + 1] ?? start;
    if (
      [start, end].every(
        (row) =>
          Array.isArray(row) &&
          row.length === 20 &&
          row.every((v) => Number.isFinite(v) && Math.abs(v) < 4096),
      )
    ) {
      const values = start.map((v, i) => v + (end[i] - v) * u);
      for (let i = 0; i < 2; i++) {
        const j = i * 5;
        Object.assign(pose.arms[i], {
          elbow: values.slice(j, j + 2),
          wrist: values.slice(j + 2, j + 4),
          hand: values[j + 4],
        });
        Object.assign(pose.legs[i], {
          knee: values.slice(j + 10, j + 12),
          ankle: values.slice(j + 12, j + 14),
          toe: values[j + 14],
        });
      }
    }
  }
  return pose;
}
export function drawAction(
  ctx,
  rig,
  atlas,
  id,
  time,
  guides = false,
  dynamics,
) {
  const pose = sampleAction(rig, id, time);
  drawDancer(ctx, rig, atlas, time, pose, undefined, dynamics);
  if (guides) drawGuides(ctx, pose);
  return pose;
}

export function stroll(rig, time, distance) {
  return actionPose(rig.a, "walk", time, rig.bounds, rig.gestures, distance);
}
