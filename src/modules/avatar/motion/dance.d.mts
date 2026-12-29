import type { Dynamics, DriverPose } from "./dynamics.mjs";
export type Rig = {
  version: 1;
  wardrobe?: { parts: string[] };
  wristJoins?: Record<
    "L" | "R",
    { checked: number; failed: number; overlap: number }
  >;
  a: Record<string, [number, number]>;
  sprite: Record<string, [number, number, number, number, number, number]>;
};
export function drawDancer(
  ctx: CanvasRenderingContext2D,
  rig: Rig,
  texture: CanvasImageSource,
  seconds: number,
  pose?: DriverPose,
  isolatedArm?: undefined,
  dynamics?: Dynamics,
): void;

export function dancePose(anchors: Rig["a"], time: number): DriverPose;
