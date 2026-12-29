import { legProjection } from "./cloth.mjs";
export function restPose(a, bounds = {}) {
  const center = (a.hipL[0] + a.hipR[0]) / 2;
  const gap = Math.max(6, (a.hipR[0] - a.hipL[0]) * 0.06);
  const result = {};
  for (const side of ["L", "R"]) {
    const s = side === "L" ? -1 : 1,
      shoe = bounds["shoe" + side],
      ankle = a["ankle" + side],
      hip = a["hip" + side],
      knee = a["knee" + side];
    const inner = shoe
      ? Math.abs(shoe[s < 0 ? 2 : 0] - ankle[0])
      : Math.abs(a.hipR[0] - a.hipL[0]) * 0.32;
    const footX =
      center +
      s *
        (Math.min(92, Math.max(35, inner)) +
          gap / 2 +
          (bounds.stanceOffset ?? 0));
    const sh = a["shoulder" + side],
      el = a["elbow" + side],
      wr = a["wrist" + side];
    const length = (p, q) =>
      Math.hypot(p[0] - q[0], p[1] - q[1]) * (bounds.armReach ?? 1);
    const upper = Math.atan2(s * (el[0] - sh[0]), el[1] - sh[1]);
    const lower = Math.atan2(s * (wr[0] - el[0]), wr[1] - el[1]);
    const angle = 0.22 + (bounds.armOffset ?? 0),
      fore = 0.19 + (bounds.armOffset ?? 0);
    const elbow = [
      sh[0] + s * length(sh, el) * Math.sin(angle),
      sh[1] + length(sh, el) * Math.cos(angle),
    ];
    const wrist = [
      elbow[0] + s * length(el, wr) * Math.sin(fore),
      elbow[1] + length(el, wr) * Math.cos(fore),
    ];
    result[side] = {
      ankle: [footX, ankle[1]],
      knee: [(hip[0] + footX) * 0.5, knee[1]],
      elbow,
      wrist,
      rotation: s * (upper - angle),
      foreRotation: s * (lower - fore),
    };
  }
  return result;
}
export function restTransform(src, rig, width, height, ppu, identify) {
  const { a, bounds } = rig;
  if (!bounds) return;
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity;
  for (let i = 0; i < src.length; i += 2) {
    const x = width / 2 + src[i] * ppu,
      y = height / 2 - src[i + 1] * ppu;
    l = Math.min(l, x);
    r = Math.max(r, x);
    t = Math.min(t, y);
    b = Math.max(b, y);
  }
  const rest = restPose(a, bounds);
  let score = Infinity,
    id;
  for (const [name, box] of Object.entries(bounds)) {
    if (!Array.isArray(box) || box.length !== 4) continue;
    const d = Math.hypot(l - box[0], t - box[1], r - box[2], b - box[3]);
    if (d < score) {
      score = d;
      id = name;
    }
  }
  if (!id || score > 66) return;
  identify?.(id);
  const side = id.slice(-1),
    v = rest[side];
  if (!v) return;
  const key = id.slice(0, -1);
  const replacements = {
    hip: a["hip" + side],
    hipCap: a["hip" + side],
    shoulder: a["shoulder" + side],
    ...v,
  };
  if (
    rig.wardrobe?.continuousLegs &&
    ["thigh", "calf", "joint"].includes(key)
  ) {
    const hip = a["hip" + side];
    return legProjection(
      hip,
      a["knee" + side],
      a["ankle" + side],
      hip,
      v.knee,
      v.ankle,
    );
  }
  const target = {
    upper: ["shoulder", "elbow"],
    fore: ["elbow", "wrist"],
    hand: ["wrist"],
    elbowCap: ["elbow"],
    thigh: ["hip", "knee"],
    hipCap: ["hip", "knee"],
    joint: ["knee"],
    calf: ["knee", "ankle"],
    shoe: ["ankle"],
  }[key];
  if (!target) return;
  const [root, end] = target,
    p = a[root + side],
    q = replacements[root];
  if (!end) {
    const angle = key === "hand" ? v.foreRotation : 0;
    return (x, y) => [
      q[0] + (x - p[0]) * Math.cos(angle) - (y - p[1]) * Math.sin(angle),
      q[1] + (y - p[1]) * Math.cos(angle) + (x - p[0]) * Math.sin(angle),
    ];
  }
  const to = a[end + side],
    dest = replacements[end];
  const delta =
    Math.atan2(dest[1] - q[1], dest[0] - q[0]) -
    Math.atan2(to[1] - p[1], to[0] - p[0]);
  const cos = Math.cos(delta),
    sin = Math.sin(delta);
  const len = Math.hypot(to[0] - p[0], to[1] - p[1]),
    scale = Math.hypot(dest[0] - q[0], dest[1] - q[1]) / len;
  return (x, y) => [
    q[0] + scale * ((x - p[0]) * cos - (y - p[1]) * sin),
    q[1] + scale * ((x - p[0]) * sin + (y - p[1]) * cos),
  ];
}
