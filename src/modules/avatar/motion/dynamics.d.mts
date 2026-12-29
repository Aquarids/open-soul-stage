import type { Rig } from "./dance.mjs";
import type { followPose } from "./follow.mjs";
export type DriverPose = {
  neck: number[];
  waist: number[];
  headAngle: number;
  gazeTurn?: number;
  faceTurn?: number;
  turn?: number;
  lean: number;
  swing: number;
  expression?: { smile: number; wink: number; hush: number; cute: number };
};
export interface Dynamics {
  controls: { wind: number };
  advance(time: number, driver: number[]): void;
  sample(time: number, at: (t: number) => DriverPose): Dynamics;
}
export function createDynamics(rig: Rig, options?: { wind?: number }): Dynamics;
export function liveDriver(
  rig: Rig,
  pose: ReturnType<typeof followPose>,
): number[];
export function motionDriver(pose: DriverPose): number[];
