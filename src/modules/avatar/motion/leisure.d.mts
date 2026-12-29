export type IdleRoom = {
  spatial?: import("../../world/spatial.mjs").Spatial;
  revision?: number;
  startX?: number;
  location: string;
  destination?: string;
  idle: string;
  height: number;
  projection?: {
    x: number;
    y: number;
    iw: number;
    ih: number;
    w: number;
    floor: number;
  };
  depth?: number;
  range: [number, number];
  windowDirection: number;
  window?: { x: number; y: number; scale: number; sign: number };
};
export function leisure(random?: () => number): (
  time: number,
  room: IdleRoom | undefined,
  active: boolean,
  affect: { sadness: number },
  command?: { target: string; elapsed: number; serial: number },
) => {
  x: number;
  y?: number;
  scale?: number;
  mode?: string;
  destination?: string;
  weight?: number;
  sign?: number;
  elapsed?: number;
  distance?: number;
} | null;
