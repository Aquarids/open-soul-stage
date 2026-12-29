export function bounds(
  o: any,
  img: HTMLImageElement,
  v: any,
  offset?: number,
): { cx: number; bottom: number; w: number; h: number };
export function drawProp(
  c: CanvasRenderingContext2D,
  img: HTMLImageElement,
  o: any,
  v: any,
  offset: number,
  t: number,
  wind: number,
  day: number,
  season?: string,
): void;

export function pavement(
  c: CanvasRenderingContext2D,
  bg: HTMLImageElement,
  v: { x: number; y: number; w: number; h: number; iw: number; ih: number },
  road: number,
  offset: number,
): void;
