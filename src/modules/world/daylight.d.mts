export function daylight(
  date?: Date,
  zone?: string,
): { day: number; gold: number; phase: string };

export function visibleAmbient(
  kind: string | undefined,
  weather: string,
  indoor: boolean,
  day: number,
): string;
