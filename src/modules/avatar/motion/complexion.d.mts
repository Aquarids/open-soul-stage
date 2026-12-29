export function cheekSample(
  atlas: ImageData,
  rig: unknown,
): number[] | undefined;
export function matchSkin(
  image: ImageData,
  tone?: number[],
  source?: number[],
): number[] | undefined;
export function matchDirection(
  image: ImageData,
  tone: number[] | undefined,
  frame: number[],
): void;
export function cleanTurnAlpha(data: Uint8ClampedArray): void;
