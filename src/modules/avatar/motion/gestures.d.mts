import type { Rig } from "./dance.mjs";
export function cuffPart(
  ctx: CanvasRenderingContext2D,
  rig: Rig,
  atlas: HTMLImageElement,
  arm: { side: string },
): {
  canvas: HTMLCanvasElement;
  x: number;
  y: number;
  baseX: number;
  baseY: number;
};
