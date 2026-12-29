import { restPose } from "./rest.mjs";
function turn([x, y], angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return (u, v) => [
    x + (u - x) * c - (v - y) * s,
    y + (u - x) * s + (v - y) * c,
  ];
}
export function idleArms(rig) {
  const rest = restPose(rig.a, rig.bounds);
  let last = 0,
    lead = 0,
    lag = 0,
    trail = 0,
    emphasis = 0;
  return (ms, pose, affect = {}, weight = 1) => {
    const dt = Math.max(0, Math.min(65, ms - last));
    last = ms;
    const smooth = (value, target, tau) =>
      value + (target - value) * -Math.expm1(-dt / tau);
    lead = smooth(lead, pose.yaw, 150);
    lag = smooth(lag, lead, 240);
    trail = smooth(trail, lag, 190);
    emphasis = smooth(
      emphasis,
      Math.min(1, (pose.parameters?.ParamMouthOpenY ?? 0) * 2.8),
      250,
    );
    const t = ms * 0.001,
      arms = {};
    const liveliness =
      1 + 0.45 * (affect.energy || 0) - 0.35 * (affect.sadness || 0);
    for (const side of ["L", "R"]) {
      const sign = side === "L" ? -1 : 1,
        phase = t * 1.34 + sign * 0.39;
      const { elbow, wrist } = rest[side];
      const cycle = Math.floor(t / 6.4);
      const selected = (cycle % 2 ? 1 : -1) === sign;
      const ease = (u) => {
        u = Math.max(0, Math.min(1, u));
        return u * u * (3 - 2 * u);
      };
      const hold = (delay) => {
        const u = (t % 6.4) - delay;
        return selected ? ease((u - 0.55) / 1.15) * ease((4.95 - u) / 1.05) : 0;
      };
      const bend = 0.095 * hold(0.14);
      const talk =
        (selected ? 1 : 0.25) *
        emphasis *
        (0.6 + 0.23 * Math.sin(3.7 * t + sign));
      const lift =
        0.04 * hold(0) +
        0.08 * talk +
        0.029 +
        (0.014 * Math.sin(phase) + 0.009 * Math.sin(0.83 * t + sign)) *
          liveliness;
      const upper = turn(
        rig.a["shoulder" + side],
        weight * (-sign * lift - 0.032 * lead),
      );
      const lower = turn(
        elbow,
        weight *
          (sign * (bend + 0.5 * talk) -
            sign * (0.018 + 0.022 * Math.sin(phase - 0.7) * liveliness) +
            0.047 * (lead - lag) -
            0.009 * lag),
      );
      const palm = turn(
        wrist,
        weight *
          (-sign * (0.045 * hold(0.24) + 0.08 * talk) +
            sign * (0.046 * Math.sin(phase - 1.2) + 0.02 * Math.sin(t * 0.67)) +
            0.13 * (lead - trail)),
      );
      const fore = (x, y) => upper(...lower(x, y));
      arms["upper" + side] = arms["elbowCap" + side] = upper;
      arms["fore" + side] = fore;
      arms["hand" + side] = (x, y) => fore(...palm(x, y));
    }
    return arms;
  };
}
