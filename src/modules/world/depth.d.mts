type LayerPair = { day: HTMLCanvasElement; night: HTMLCanvasElement };
export type Depth = {
  kind: "windows" | "room" | "outdoor";
  panes?: number[][];
  bounds?: number[];
  edge?: number[];
  separate?: boolean;
};
export function splitBackdrop(
  create: (w: number, h: number) => HTMLCanvasElement,
  base: HTMLImageElement,
  place: { indoor: boolean; windows: number[][]; depth?: Depth; floor: number },
  distance?: HTMLImageElement,
): LayerPair | undefined;
export function drawDistance(
  c: CanvasRenderingContext2D,
  layers: LayerPair | undefined,
  viewport: { x: number; y: number; iw: number; ih: number },
  day: number,
): void;
