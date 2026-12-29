export const turnSpeed: number, turnLead: number, turnScale: number;
export const angles: {
  front: number;
  right: number;
  back: number;
  left: number;
};
export function arc(from: number, to: number): number;
export function turnSample(
  angle: number,
  counts?: number[],
): {
  sheet: number;
  frame: number;
  mirror: number;
};
export function bearing(from: number, to: number, elapsed: number): number;
