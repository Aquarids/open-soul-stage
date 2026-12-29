import { metricGrid, unproject } from "./spatial.mjs";
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export function groundPlane(place) {
  if (place.spatial?.version === 1 && place.ground?.camera) return place.ground;
  const edge = place.ground?.edge;
  const valid =
    Array.isArray(edge) &&
    edge.length === 5 &&
    edge.every((n) => Number.isFinite(n) && n >= 0.28 && n < 0.95);
  const far = clamp(
    place.road || place.floor - (place.indoor ? 0.23 : 0.26),
    0.42,
    0.86,
  );
  return {
    edge: valid ? edge : Array(5).fill(far),
    vanish: clamp(
      Number.isFinite(place.ground?.vanish) ? place.ground.vanish : 0.5,
      0.1,
      0.9,
    ),
  };
}
export function farEdge(plane, x) {
  const i = clamp(x, 0, 1) * 4,
    j = Math.min(3, Math.floor(i));
  return plane.edge[j] + (i - j) * (plane.edge[j + 1] - plane.edge[j]);
}
export function gridLines(plane) {
  if (plane.camera) return metricGrid(plane);
  const lines = [];
  for (let j = 0; j <= 8; j++) {
    const z = j / (16 - j),
      row = [];
    for (let i = 0; i <= 32; i++) {
      const x = i / 32,
        y = farEdge(plane, x);
      row.push([x, y + (1 - y) * z]);
    }
    lines.push(row);
  }
  for (let j = -6; j <= 18; j++) {
    const x = j / 12,
      top = plane.vanish + (x - plane.vanish) * 0.44;
    lines.push([
      [top, farEdge(plane, top)],
      [x, 1],
    ]);
  }
  return lines;
}
export function grounded(objects, plane) {
  const list = objects.map((o) => ({ ...o }));
  for (const o of list) {
    const parent = list.find((p) => p.uid && p.uid === o.support && p.surface);
    if (
      parent &&
      Math.abs(o.x - parent.x) < parent.height * 0.48 &&
      Math.abs(o.y - (parent.y - parent.height * parent.surface)) < 0.11
    )
      o.y = parent.y - parent.height * parent.surface;
  }
  for (const o of list) {
    if (o.mount === "ceiling" || o.support === "ceiling") {
      o.support = "ceiling";
      o.y = o.height;
      o.contactY = 0;
      continue;
    }
    if (
      o.mount === "wall" ||
      o.support === "wall" ||
      (o.motion === "hang" && !o.mount)
    ) {
      o.support = "wall";
      o.contactY = o.y;
      continue;
    }
    if (plane.camera && o.metric && o.support === "floor") continue;
    const inset = Math.min(0.13, o.height * 0.2);
    const min =
      Math.max(farEdge(plane, o.x - inset), farEdge(plane, o.x + inset)) +
      inset;
    o.support = "floor";
    o.contactY = clamp(Math.max(o.y, min), 0, 1);
  }
  for (const o of list) {
    if (o.support !== "floor" || (plane.camera && o.metric)) continue;
    const table = list.find(
      (p) =>
        p !== o &&
        p.surface &&
        Math.abs(o.x - p.x) < p.height * 0.48 &&
        Math.abs(o.y - (p.y - p.height * p.surface)) < 0.06 &&
        o.height < p.height,
    );
    if (table) {
      o.support = table.uid;
      o.y = table.contactY - table.height * table.surface;
      o.contactY = table.contactY + 0.0001;
    } else o.y = o.contactY;
  }
  return list;
}
export function inFront(o, feetY, plane, feetX = 0.5) {
  if (o.layerOverride || o.support === "wall" || o.support === "ceiling")
    return o.depth === "front";
  if (plane?.camera && o.metric) {
    try {
      return o.metric.Z < unproject(plane.camera, feetX, feetY)[1] - 0.01;
    } catch {}
  }
  return (o.contactY ?? o.y) > feetY + 0.003;
}

export function windowContact(preferred, left, right, feetY, half, objects) {
  const blockers = objects.filter(
    (o) => o.support === "floor" && o.y >= feetY && o.y - o.height <= feetY,
  );
  const candidates = [
    preferred,
    left,
    right,
    ...blockers.flatMap((o) => [
      o.x - o.width / 2 - half,
      o.x + o.width / 2 + half,
    ]),
  ].map((v) => clamp(v, left, right));
  const score = (x) =>
    Math.abs(x - preferred) +
    blockers.reduce(
      (v, o) => v + Math.max(0, half + o.width / 2 - Math.abs(o.x - x)) * 4,
      0,
    );
  return candidates.reduce(
    (best, x) => (score(x) < score(best) ? x : best),
    preferred,
  );
}
