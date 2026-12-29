export type Ground = {
  camera?: import("./spatial.mjs").Camera;
  edge: number[];
  vanish: number;
};
export function gridLines(plane: Ground): number[][][];
export function farEdge(plane: Ground, x: number): number;
export function inFront(
  o: {
    contactY?: number;
    y: number;
    depth: string;
    support?: string;
    layerOverride?: boolean;
  },
  feetY: number,
  plane?: Ground,
  feetX?: number,
): boolean;

export function windowContact(
  preferred: number,
  left: number,
  right: number,
  feetY: number,
  half: number,
  objects: {
    x: number;
    y: number;
    width: number;
    height: number;
    support?: string;
  }[],
): number;
