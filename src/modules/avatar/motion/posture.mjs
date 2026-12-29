const clamp = (v, l, h) => Math.max(l, Math.min(v, h));
const ease = (v) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(v, 0, 1));
const mix = (a, b, w) => a + (b - a) * w;
export function reach(shoulder, target, upper, lower, sign) {
  const dx = (target[0] - shoulder[0]) * sign,
    dy = target[1] - shoulder[1];
  const r = clamp(
    Math.hypot(dx, dy),
    Math.sqrt(
      upper * upper + lower * lower + 2 * upper * lower * Math.cos(2.37),
    ),
    upper + lower - 0.01,
  );
  const a = clamp(
    Math.atan2(dx, dy) +
      Math.acos(
        clamp((r * r + upper * upper - lower * lower) / (2 * r * upper), -1, 1),
      ),
    -0.14,
    1.22,
  );
  const bend = Math.acos(
    clamp((r * r - upper * upper - lower * lower) / (2 * upper * lower), -1, 1),
  );
  return [a, a - bend];
}
const targets = {
  relaxed: [
    [0.31, 1.05, 0, 0.02],
    [0.31, 1.05, 0.02, 0.02],
  ],
  together: [
    [0.018, 0.82, 0.38, 0.05],
    [0.04, 0.73, 0.6, 0.08],
  ],
  waist: [
    [0.2, 0.72, 0.08, 0.04],
    [0.29, 1.1, 0.08, 0.02],
  ],
  listen: [
    [0.31, 1, 0.1, 0],
    [0.065, 0.5, 0.49, 0.07],
  ],
  offer: [
    [0.1, 0.76, 0.32, 0.09],
    [0.83, 0.44, 1, 0.24],
  ],
  greet: [
    [0.31, 1.08, 0.05, 0],
    [0.99, -0.03, 0.99, -0.12],
  ],
  think: [
    [0.04, 0.72, 0.28, 0.07],
    [0.05, 0.12, 0.46, 0.18],
  ],
  folded: [
    [-0.08, 0.55, 0.1, 0.02],
    [-0.075, 0.42, 0.03, 0.04],
  ],
  excited: [
    [0.1, 0.34, 0.42, 0.07],
    [0.1, 0.34, 0.58, 0.07],
  ],
  explain: [
    [0.84, 0.45, 1, 0.12],
    [0.19, 0.72, 0.1, 0],
  ],
};
export const postureNames = Object.keys(targets);
export function postureArms(
  rig,
  seconds,
  {
    stance,
    talking = 0,
    energy = 0,
    sadness = 0,
    yaw = 0,
    weight = 1,
    clearance,
  } = {},
) {
  const t = Math.max(0, seconds);
  const current = Object.hasOwn(targets, stance) ? stance : "relaxed";
  return ["L", "R"].map((side, index) => {
    const sign = index ? 1 : -1,
      sh = rig.a["shoulder" + side],
      el = rig.a["elbow" + side],
      wr = rig.a["wrist" + side];
    const size = (p, q) =>
      Math.hypot(q[0] - p[0], q[1] - p[1]) * (rig.bounds?.armReach ?? 1);
    const upper = size(sh, el),
      lower = size(el, wr),
      span = upper + lower;
    const target = (name) => {
      const [x, y, roll, flick] = targets[name][index];
      const open = x > 0.6;
      const angles =
        name === "think" && index
          ? [0.09, -2.32]
          : open
            ? [name === "greet" ? 1.02 : 0.66, name === "greet" ? 2.68 : 1.42]
            : reach(
                sh,
                [rig.a.waist[0] + sign * x * span, sh[1] + y * span],
                upper,
                lower,
                sign,
              );
      return [...angles, roll, flick];
    };
    const angles = target(current);
    const idle = current === "relaxed";
    if (idle) {
      const outside = Math.abs(sh[0] - rig.a.waist[0]);
      const spread = clamp(
        ((clearance ?? outside + span * 0.21) - outside) / span,
        0.115,
        0.32,
      );
      const sway = Math.sin(t * 0.78 + index * Math.PI) * 0.018;
      angles[0] = Math.asin(spread) + 0.048 + sway;
      angles[1] = Math.asin(spread) - 0.052 - sway;
      angles[2] = 0.47 + 0.025 * Math.sin(t * 0.8 + index);
      angles[3] = 0.05;
    }
    const anim = (k) => angles[k];
    const wave = current === "greet" && index ? Math.sin(t * 5) * 0.16 : 0;
    const talk =
      clamp(talking, 0, 1) *
      (0.5 + 0.5 * Math.sin(t * 4 + index)) *
      (index ? 0.12 : 0.05);
    const a1 = mix(
      0.22,
      anim(0) +
        0.018 * Math.sin(t * 1.1 + index) +
        talk * 0.32 +
        sign * yaw * (idle ? 0.018 : 0.055),
      weight,
    );
    const a2 = mix(
      0.16,
      anim(1) +
        wave +
        (idle ? 0.016 : 0.045) * Math.sin(t * 1.19 + index) +
        talk +
        sign * yaw * (idle ? 0.015 : 0.06),
      weight,
    );
    const elbow = [
      sh[0] + sign * upper * Math.sin(a1),
      sh[1] + upper * Math.cos(a1),
    ];
    const wrist = [
      elbow[0] + sign * lower * Math.sin(a2),
      elbow[1] + lower * Math.cos(a2),
    ];
    return {
      side,
      shoulder: sh,
      elbow,
      wrist,
      upperAngle: a1,
      foreAngle: a2,
      roll: clamp(
        (anim(2) + talk * 0.22 + energy * 0.025 - sadness * 0.025) * weight,
        0,
        1,
      ),
      wristBend:
        sign *
        (anim(3) + wave * 0.7 + Math.sin(t * 1.2) * (idle ? 0.014 : 0.035)) *
        weight,
      stance: current,
    };
  });
}
export function armIntent(arm, bodyTurn = 0) {
  const sign = arm.side === "L" ? -1 : 1;
  const axis = (p, q) => Math.atan2((q[0] - p[0]) * sign, q[1] - p[1]);
  const upper = axis(arm.shoulder, arm.elbow);
  const lower = axis(arm.elbow, arm.wrist);
  const flex = Math.abs(
    Math.atan2(Math.sin(lower - upper), Math.cos(lower - upper)),
  );
  const turn = clamp(bodyTurn, -1, 1) * sign;
  const lift = ease((Math.abs(lower) - 0.45) / 1.9);
  const outwards = ease((lower + 0.2) / 1.4);
  const inward = ease((-lower - 0.25) / 1.1);
  const natural = 0.5 + lift * (0.43 * outwards - 0.32 * inward);
  const target = arm.roll ?? natural;
  const handDown = clamp(1 - lift, 0, 1);
  const rest = arm.stance === "relaxed" || (!arm.stance && arm.roll == null);
  const tilt = rest
    ? target
    : target + (natural - target) * 0.12 * ease(flex / 1.6);
  const roll = clamp(tilt + turn * 0.31 * (1 - lift * 0.6), 0, 1);
  const bend = arm.wristBend ?? clamp((arm.hand ?? 0) * 0.16, -0.2, 0.2);
  return {
    roll,
    bend: clamp(
      bend + sign * handDown * (rest && arm.wristBend == null ? 0.08 : 0),
      -0.38,
      0.38,
    ),
  };
}
