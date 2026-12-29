export const turnSpeed = 2;
export const turnLead = 0.16 / turnSpeed;
export const turnScale = 1.34 / turnSpeed;
export const angles = { front: 0, right: 90, back: 180, left: -90 };
export const arc = (from, to) =>
  ((((to - from + 540) % 360) + 360) % 360) - 180;
export function turnSample(angle, counts = [9, 9]) {
  const wrapped = ((((angle + 180) % 360) + 360) % 360) - 180;
  const yaw = Math.abs(wrapped),
    arc = yaw >= 90 ? 1 : 0;
  const steps = counts[arc] + 1;
  const index = Math.round(((yaw - 90 * arc) * steps) / 90);
  const mirror = wrapped < 0 && !(arc === 1 && index === steps) ? -1 : 1;
  if (index === 0 || index === steps)
    return { sheet: 0, frame: arc + Number(index === steps), mirror };
  return { sheet: arc + 1, frame: index - 1, mirror };
}
export function bearing(from, to, elapsed) {
  const delta = arc(from, to),
    u = Math.max(0, Math.min(1, elapsed / (Math.abs(delta) * 0.003 || 1)));
  return (
    from + delta * (u - (0.12 * Math.sin(2 * Math.PI * u)) / (2 * Math.PI))
  );
}
