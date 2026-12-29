const radius = 0.105;
export function surfaceSlots(scene, fixture) {
  if (!Number.isFinite(fixture.surface) || !fixture.bounds) return [];
  const [left, back, right, front] = fixture.bounds;
  const y = fixture.surface;
  const obstacles = [];
  for (const [, , cx, cy, cz, w, h, d, angle] of scene.parts ?? []) {
    if (cy + h / 2 <= y + 0.005 || cy - h / 2 > y + 0.3) continue;
    const c = Math.abs(Math.cos(angle)),
      s = Math.abs(Math.sin(angle));
    const dx = (w * c + d * s) / 2 + radius,
      dz = (w * s + d * c) / 2 + radius;
    if (cx + dx > left && cx - dx < right && cz + dz > back && cz - dz < front)
      obstacles.push([cx - dx, cz - dz, cx + dx, cz + dz]);
  }
  const steps = (length) => Math.min(16, Math.floor(length / (2 * radius)));
  const cols = steps(right - left),
    rows = steps(front - back);
  const spots = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = left + ((i + 0.5) * (right - left)) / cols,
        z = front - ((j + 0.5) * (front - back)) / rows;
      if (
        !obstacles.some(([l, b, r, f]) => x >= l && x <= r && z >= b && z <= f)
      )
        spots.push([x, y, z]);
    }
  return spots;
}
export function vacantSlot(slots, placed) {
  return slots.find((_, i) => !placed.some((p) => p.slot === i));
}
