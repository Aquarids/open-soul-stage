export function sampleNpc(track, now) {
  const { frames, start, end } = track;
  if (now < start || now >= end) return;
  const index = frames.findIndex((f) => f.at > now);
  const a = frames[index - 1] ?? frames[0],
    b = frames[index] ?? a;
  const u = (now - a.at) / Math.max(1, b.at - a.at);
  const position = a.point.map((x, i) => x + (b.point[i] - x) * u);
  const yaw = Math.atan2(b.point[0] - a.point[0], b.point[2] - a.point[2]);
  const direction = b.moving ? yaw : a.yaw;
  const ease = Math.min(1, (now - a.at) / 210);
  return {
    position,
    yaw:
      a.yaw +
      Math.atan2(Math.sin(direction - a.yaw), Math.cos(direction - a.yaw)) *
        ease,
    moving: !!b.moving,
    distance: a.distance + (b.distance - a.distance) * u,
    action: a.action,
    opacity: Math.min(1, (now - start) / 780, (end - now) / 980),
  };
}
