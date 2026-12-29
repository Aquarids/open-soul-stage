import { actionPose } from "./actions.mjs";
import { wholeLookRig } from "./whole-look.mjs";
import { postureArms } from "./posture.mjs";

const clamp = (x, l, h) => Math.max(l, Math.min(h, x));
const mix = (x, y, w) => x + (y - x) * w;

export function bindPerformer(rig, look, lookTexture) {
  const deform = wholeLookRig(look, rig);

  const base = actionPose(rig.a, "smile", 0, rig.bounds, rig.gestures);
  const state = [null, null];
  let start,
    last,
    talk = 0;
  return (ms, pose, next = {}, affect = {}, stance) => {
    start ??= ms;
    const dt = last == null ? 1 : clamp((ms - last) / 1000, 0, 0.08);
    last = ms;
    talk = mix(
      talk,
      clamp((next.parameters?.ParamMouthOpenY ?? 0) * 2.7, 0, 1),
      1 - Math.exp(-dt * 5),
    );
    const rest = postureArms(rig, (ms - start) / 1000, {
      stance: next.turnRest ? "relaxed" : stance,
      energy: affect.energy,
      sadness: affect.sadness,
      yaw: next.yaw,
      talking: talk,
      weight: next.armWeight ?? 1,
      clearance: deform.clearance,
    });
    const active = next.turnRest ? rest : (pose?.arms ?? rest);
    const arms = active.map((arm, i) => {
      const prev = state[i];
      const v = { ...arm };
      if ((!pose || next.turnRest) && prev) {
        const sign = i ? 1 : -1;
        const tilt = (a, b) => Math.atan2((b[0] - a[0]) * sign, b[1] - a[1]);
        for (const [root, end, speed] of [
          ["shoulder", "elbow", 2.2],
          ["elbow", "wrist", 4.4],
        ]) {
          const a = tilt(prev[root], prev[end]),
            target = tilt(arm[root], arm[end]);
          const angle = next.turnRest
            ? mix(a, target, 1 - Math.exp(-dt * 19))
            : a +
              clamp(
                (target - a) * (1 - Math.exp(-dt * 8)),
                -dt * speed,
                dt * speed,
              );
          const length = Math.hypot(
            arm[root][0] - arm[end][0],
            arm[root][1] - arm[end][1],
          );
          v[end] = [
            v[root][0] + sign * length * Math.sin(angle),
            v[root][1] + length * Math.cos(angle),
          ];
        }
        v.wristBend = mix(
          prev.wristBend ?? 0,
          arm.wristBend,
          1 - Math.exp(-dt * 8),
        );
      }
      state[i] = v;
      return v;
    });
    const motion = { ...(pose ?? base), arms };
    const body = deform(motion, next.breath ?? 0, pose ? null : next);
    const result = { torso: { ...body, texture: lookTexture } };
    return result;
  };
}
