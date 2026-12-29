import type { Dynamics, DriverPose } from "./dynamics.mjs";
import type { Rig } from "./dance.mjs";
export function followPose(read: (key: string) => number | undefined): {
  yaw: number;
  pitch: number;
  armWeight?: number;
  scowl?: number;
  frown?: number;
  roll: number;
  breath: number;
  eyeOpen: number;
  parameters: Record<string, number>;
};
export function sharedFollow(
  core: { getDrawableVertices(index: number): Float32Array },
  anchors: Rig["a"],
  width: number,
  height: number,
  pixelsPerUnit: number,
  rig?: Rig,
  renderer?: {
    getClippingMaskBufferSize(): number;
    setClippingMaskBufferSize(n: number): void;
  },
): {
  update(
    pose: ReturnType<typeof followPose>,
    dynamics?: Dynamics,
    body?: unknown,
    assets?: unknown,
    clock?: number,
    affect?: import("../../behavior/affect.mjs").Affect,
  ): void;
  dispose(): void;
};
