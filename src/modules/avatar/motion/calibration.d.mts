import type { Rig } from "./dance.mjs";
import type { followPose } from "./follow.mjs";
export type Calibration = { face?: number; arms?: number; legs?: number };
export function stabilize<T>(rig: Rig, pose: T, fit?: Calibration): T;
export function stabilizeFocus(
  next: ReturnType<typeof followPose>,
  fit?: Calibration,
): void;
export function correctionFactor(
  level: number | undefined,
  mild: number,
  strong: number,
): number;
