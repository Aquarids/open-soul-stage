export type LegSample = { v: number; width: number; center: number };
export function rearFit(
  front: ImageData,
  rear: ImageData,
  frames: number[][],
  rig: unknown,
): LegSample[] | undefined;
