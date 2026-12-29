const { sqrt, hypot, min, max } = Math;
const clamp = (x, lo, hi) => min(hi, max(lo, x));
export function legIK(hip, ankle, upper, lower, side, raised, gait = null) {
  const x = ankle[0] - hip[0],
    y = ankle[1] - hip[1],
    plane = hypot(x, y);
  const reach = upper + lower;
  const fold = sqrt(max(0, 1 - (plane / reach) ** 2));
  const ankleZ =
    (upper - lower) * fold * 0.75 - (gait?.depth ?? 0) * reach * 0.28;
  const length = hypot(plane, ankleZ);
  const along = (upper ** 2 + length ** 2 - lower ** 2) / (2 * length);
  const radius = sqrt(max(0, upper ** 2 - along ** 2));
  const lateral = gait
    ? side * 0.012 + (gait.heading ?? 0) * 0.29 * raised
    : clamp(
        side * 0.12 + (0.48 * x) / reach + side * 0.11 * raised,
        -0.32,
        0.32,
      );
  const forward = sqrt(1 - lateral * lateral);
  const center = along / length;
  const sweep = (radius * lateral) / plane;
  const depth = (radius * forward) / (length * plane);
  const knee = [
    hip[0] + x * center + y * sweep - x * ankleZ * depth,
    hip[1] + y * center - x * sweep - y * ankleZ * depth,
  ];
  const kneeZ = ankleZ * center + plane * plane * depth;
  return { knee, kneeZ, ankleZ };
}
export function fitSupport(waist, legs) {
  const [l, r] = legs;
  const f = clamp(r.weight - l.weight, -1, 1);
  const target = f > 0 ? r : l;
  const shift =
    (target.ankle[0] - target.offset[0] - waist[0]) * 0.63 * Math.abs(f);
  const x = waist[0] + shift;
  let y = waist[1];
  for (const leg of legs) {
    const dx = x + leg.offset[0] - leg.ankle[0];
    const radius = (leg.upper + leg.lower) * 0.997;
    const lowerBound =
      leg.ankle[1] - leg.offset[1] - sqrt(max(0, radius * radius - dx * dx));
    y = (y + lowerBound + hypot(y - lowerBound, 7)) * 0.5;
  }
  return [x, y];
}
