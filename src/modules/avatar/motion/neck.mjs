export function headFrame(a, driver = {}) {
  const span = Math.max(48, Math.min(150, a.eyeR[0] - a.eyeL[0]));
  const { yaw = 0, roll = 0, pitch = 0, breath = 0 } = driver;
  const angle = roll * 0.032 + yaw * 0.026;
  const turn = Math.max(-1, Math.min(1, driver.chestYaw ?? yaw));
  const chest = {
    shift: turn * span * 0.2,
    tilt: turn * 0.038,
    lift: -(driver.chestPitch ?? pitch) * span * 0.06,
  };
  const dx = yaw * 0.19 * span + chest.shift,
    dy = -pitch * 0.105 * span - breath * 4 + chest.lift;
  return {
    chest,
    dx,
    dy,
    angle,
    cos: Math.cos(angle) - 1,
    sin: Math.sin(angle),
    neck: [a.neck[0] + dx, a.neck[1] + dy],
  };
}
const ease = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
export function neckInfluence(a, x, y, rootY) {
  const [nx, ny] = a.neck;
  const span = Math.max(20, a.eyeR[0] - a.eyeL[0]);
  const down = 1 - ease((y - ny - 4) / Math.max(28, rootY - ny - 4));
  const across = 1 - ease((Math.abs(x - nx) - 0.45 * span) / (0.75 * span));
  return down * across;
}

export function chestPoint(a, chest, x, y) {
  if (!chest) return [x, y];
  const shoulder = (a.shoulderL[1] + a.shoulderR[1]) / 2;
  const weight = ease((a.waist[1] - y) / Math.max(1, a.waist[1] - shoulder));
  const lateral = x - a.neck[0];
  return [
    x + weight * (chest.shift - lateral * chest.tilt ** 2 * 5),
    y + weight * (chest.lift + lateral * chest.tilt),
  ];
}
export function chestArm(a, chest, arm) {
  if (!chest) return arm;
  const shoulder = chestPoint(a, chest, ...arm.shoulder);
  const shift = (point, k) => [
    point[0] + (shoulder[0] - arm.shoulder[0]) * k,
    point[1] + shoulder[1] - arm.shoulder[1],
  ];
  return {
    ...arm,
    shoulder,
    elbow: shift(arm.elbow, 0.86),
    wrist: shift(arm.wrist, 0.67),
  };
}
