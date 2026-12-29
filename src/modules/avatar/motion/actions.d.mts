import type { Dynamics, DriverPose } from "./dynamics.mjs";
import type { Rig } from "./dance.mjs";
export const actions: {
  id: string;
  label: string;
  duration: number;
  peak: number;
}[];
export function drawAction(
  ctx: CanvasRenderingContext2D,
  rig: Rig,
  atlas: CanvasImageSource,
  id: string,
  time: number,
  guides?: boolean,
  dynamics?: Dynamics,
): void;

export function sampleAction(rig: Rig, id: string, time: number): DriverPose;

export function stroll(rig: Rig, time: number, distance: number): DriverPose;
