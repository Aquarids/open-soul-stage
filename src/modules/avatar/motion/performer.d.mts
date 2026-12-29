export function bindPerformer(
  rig: unknown,
  look: ImageData,
  lookTexture: number,
): (
  time: number,
  pose: unknown,
  next: unknown,
  affect: unknown,
  stance?: string,
) => Record<string, unknown>;
