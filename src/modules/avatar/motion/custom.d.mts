import type { DriverPose } from "./dynamics.mjs";
import type { Rig } from "./dance.mjs";
export type CustomClip = {
  duration: number;
  kind: "action" | "expression";
  frames: Array<{ t: number } & Record<string, number>>;
};
export function customPose(
  rig: Rig,
  clip: CustomClip,
  time: number,
): DriverPose & {
  eyeOpenness: { L: number; R: number };
  gaze: number[];
  brow: number;
  open: number;
};
