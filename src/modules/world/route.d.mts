export type Route = {
  at: number;
  start: number;
  speed: number;
  seconds: number;
  delay?: number;
};
export function routeAt(
  route: Route | undefined,
  now: number,
): { remaining?: number; elapsed: number; offset: number; walking: boolean };
export function onRoad(x: number, rate: number, offset: number): number;
export function wrap(value: number): number;
