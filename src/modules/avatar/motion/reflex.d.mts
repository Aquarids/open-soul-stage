import type { Reflex } from "../../behavior/affect.mjs";
export function reflexPose(
  reaction: Reflex | undefined,
  age: number,
  releaseAge?: number,
): {
  pitch: number;
  scowl: number;
  frown: number;
  open: number;
  yaw: number;
  roll: number;
  gaze: number;
  smile: number;
  left: number;
  right: number;
};
