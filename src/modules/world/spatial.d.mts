export type Camera = {
  eyeM: number;
  horizon: number;
  vanish: number;
  fov: number;
  aspect: number;
  tilt: number;
  c: number;
  s: number;
  f: number;
};
export type Spatial = {
  camera: Camera;
  path: number[][];
  actorM: number;
  reference: string;
  surface: string;
  version: number;
};
export function validFoot(
  c: Camera,
  edge: number[],
  objects: unknown[],
  x: number,
  y: number,
): boolean;
export function samplePath(
  space: Spatial,
  t: number,
): { x: number; y: number; height: number; X: number; Z: number };
export function unproject(
  cam: Camera,
  x: number,
  y: number,
  Y?: number,
): number[];
export function project(
  cam: Camera,
  X: number,
  Z: number,
  Y?: number,
): number[];
export function heightAt(
  cam: Camera,
  x: number,
  y: number,
  meters: number,
): number;
