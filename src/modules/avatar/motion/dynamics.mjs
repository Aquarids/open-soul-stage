const { min, max, sin, cos, abs, PI } = Math;
const clamp = (v, l, h) => min(h, max(l, v));
const unit = (v) => clamp(v, 0, 1);
const smooth = (v) => unit(v) ** 2 * (3 - 2 * unit(v));
export const flexible = [
  "hairBack",
  "hairL",
  "hairR",
  "fringe",
  "skirt",
  "accessory",
  "tail",
];
const materials = {
  hairBack: [9, 5, 1.46, 0.58, 1, 0.77],
  hairL: [3, 4, 1.97, 0.68, 0.41, 0.38],
  hairR: [3, 4, 2.08, 0.65, 0.44, 0.42],
  fringe: [5, 3, 2.72, 0.71, 0.19, 0.15],
  skirt: [7, 4, 1.87, 0.57, 0.32, 0.68],
  accessory: [3, 3, 2.63, 0.56, 0.4, 0.54],
  tail: [1, 6, 1.26, 0.52, 0.62, 0.79],
};
const dt = 1 / 120;
const angularLimit = {
  hairBack: 0.245,
  hairL: 0.098,
  hairR: 0.098,
  fringe: 0.082,
  skirt: 0.14,
  accessory: 0.21,
  tail: 0.265,
};
export function motionDriver(pose) {
  return [
    pose.neck[0],
    pose.neck[1],
    pose.headAngle,
    pose.waist[0],
    pose.waist[1],
    pose.lean,
    pose.swing,
  ];
}
export function liveDriver(rig, pose) {
  const { neck, waist, eyeR, eyeL } = rig.a;
  const size = clamp(eyeR[0] - eyeL[0], 48, 150);
  return [
    neck[0] + pose.yaw * 0.19 * size,
    neck[1] - pose.pitch * 0.105 * size - pose.breath * 4,
    pose.roll * 0.032 + pose.yaw * 0.026,
    waist[0],
    waist[1],
    0,
    0,
  ];
}
export function hairKnots(rig, ctx) {
  const cell = rig.sprite.hairBack;
  if (!cell) return;
  const [x, y, w, h] = cell;
  const bytes = ctx.getImageData(x, y, w, h).data;
  const mass = new Float32Array(w);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = 4 * (j * w + i),
        luma = (bytes[k] + 2 * bytes[k + 1] + bytes[k + 2]) / 1020;
      mass[i] += (bytes[k + 3] / 255) * (0.35 + 0.65 * luma) * (j / h) ** 4;
    }
  const smoothMass = mass.map((_, i) => {
    let sum = 0;
    for (let k = -3; k <= 3; k++)
      sum += mass[clamp(i + k, 0, w - 1)] * (4 - abs(k));
    return sum / 16;
  });
  const valleys = [],
    gap = max(12, Math.round(w * 0.083));
  for (let i = gap; i < w - gap; i++) {
    if (smoothMass[i] > smoothMass[i - 1] || smoothMass[i] >= smoothMass[i + 1])
      continue;
    let a = 0,
      b = 0;
    for (let k = 1; k < gap; k++) {
      a = max(a, smoothMass[i - k]);
      b = max(b, smoothMass[i + k]);
    }
    const contrast = min(a, b) - smoothMass[i];
    if (contrast > h * 0.002) valleys.push({ i, contrast });
  }
  const tips = [0, w];
  for (const { i } of valleys.sort((a, b) => b.contrast - a.contrast)) {
    if (tips.every((k) => abs(k - i) >= gap)) tips.push(i);
  }
  return tips.sort((a, b) => a - b).map((i) => i / w);
}
export function bindSecondary(rig, ctx) {
  const hair = hairKnots(rig, ctx);
  rig.secondary = {
    version: 1,
    hairKnots: hair,
    materials: flexible.filter((key) => rig.sprite[key]),
    hz: 120,
  };
  return rig.secondary;
}
function makePart(id, rig) {
  if (rig.secondary?.check?.parts?.[id]?.enabled === false) return;
  const box = rig.bounds?.[id];
  if (!box || box.length !== 4 || !box.every(Number.isFinite)) return;
  const [l, t, r, b] = box,
    w = r - l,
    h = b - t;
  if (w < 4 || h < 4) return;
  const [lanes, n, freq, damping, drag, inertia] = materials[id];
  const horizontal = id === "tail";
  const dir = (l + r) / 2 >= rig.a.waist[0] ? 1 : -1;
  const size = horizontal ? w : h;
  const knots = rig.secondary?.hairKnots;
  const validKnots =
    id === "hairBack" &&
    Array.isArray(knots) &&
    knots.length >= 3 &&
    knots.length <= 14 &&
    knots.every(
      (v, i) =>
        Number.isFinite(v) &&
        v >= 0 &&
        v <= 1 &&
        (!i || v - knots[i - 1] > 0.04),
    );
  const count = validKnots ? knots.length : lanes;
  const chains = Array.from({ length: count }, (_, j) => {
    const u = validKnots ? knots[j] : j / max(1, count - 1);
    const phase = j * 1.731 + id.length * 0.5;
    const omega = 2 * PI * freq * (1 + 0.13 * sin(phase));
    return {
      u,
      phase,
      omega,
      angle: new Float64Array(n + 1),
      velocity: new Float64Array(n + 1),
      x: new Float64Array(n + 1),
      y: new Float64Array(n + 1),
    };
  });
  return {
    id,
    chains,
    l,
    t,
    r,
    b,
    w,
    h,
    size,
    n,
    damping,
    drag,
    inertia,
    horizontal,
    dir,
  };
}
export function createDynamics(rig, { wind = 1 } = {}) {
  const parts = new Map();
  for (const id of flexible) {
    const p = makePart(id, rig);
    if (p) parts.set(id, p);
  }
  let now = null,
    prev,
    velocity,
    acceleration;
  const controls = { wind: clamp(wind, 0, 2) };
  function reset(time, driver) {
    now = time;
    prev = driver.slice();
    velocity = driver.map(() => 0);
    acceleration = driver.map(() => 0);
    for (const part of parts.values())
      for (const chain of part.chains)
        for (const key of ["angle", "velocity", "x", "y"]) chain[key].fill(0);
  }
  function integrate(t, driver) {
    for (let i = 0; i < driver.length; i++) {
      const v = velocity[i],
        target = (driver[i] - prev[i]) / dt;
      velocity[i] += (target - v) * 0.16;
      acceleration[i] += ((velocity[i] - v) / dt - acceleration[i]) * 0.18;
      prev[i] = driver[i];
    }
    const breeze =
      controls.wind *
      (0.38 * sin(t * 1.67) +
        0.24 * sin(t * 2.83 + 0.35) +
        0.14 * sin(t * 4.41 + 1.4) +
        0.29 * sin(t * 0.83 + 0.6));
    for (const p of parts.values()) {
      const head = p.id.startsWith("hair") || p.id === "fringe",
        i = head ? 0 : 3;
      const rot = head ? 2 : p.id === "skirt" || p.horizontal ? 6 : 5;
      const ax = acceleration[i],
        ay = acceleration[i + 1];
      const tilt = driver[rot],
        angAccel = acceleration[rot];
      for (const strand of p.chains) {
        const { u, phase, omega, angle, velocity: v, x, y } = strand;
        const side = 2 * u - 1;
        const gust =
          breeze * (1 + 0.18 * sin(phase + t * 1.2)) +
          controls.wind * 0.13 * sin(t * 3.3 + phase);
        const forcing = p.horizontal
          ? -ay / 3600 -
            (ax * p.dir) / 8400 -
            (angAccel * p.size * p.dir) / 6000
          : -ax / 3200 + (angAccel * p.size) / 6200 + (ay * side) / 9000;
        const gravity = p.horizontal ? -tilt * p.dir : tilt;
        const cap = angularLimit[p.id];
        const drive =
          cap * Math.tanh((forcing * p.inertia + gravity * 0.62) / cap);
        const ambient =
          gust * p.drag * 0.165 +
          (p.horizontal
            ? 0.095 * sin(2.15 * t + 0.4) + 0.04 * sin(3.2 * t)
            : 0);
        const ds = p.size / p.n;
        for (let j = 1; j <= p.n; j++) {
          const f = j / p.n;
          const target = (drive + ambient) * (0.28 + 0.72 * f);
          const rate = omega * (1.32 - 0.36 * f);
          const accel =
            rate *
              rate *
              (target - angle[j] + 0.85 * (angle[j - 1] - angle[j])) -
            2 * rate * p.damping * v[j];
          v[j] += accel * dt;
          angle[j] = clamp(angle[j] + v[j] * dt, -cap, cap);
          if (abs(angle[j]) >= cap) v[j] *= 0.4;
          const lateral = sin(angle[j]) * ds;
          const shorten = (cos(angle[j]) - 1) * ds;
          const kick = clamp(ay / 16000, -0.09, 0.09) * p.inertia * f;
          if (p.horizontal) {
            x[j] = x[j - 1] + shorten * p.dir;
            y[j] = y[j - 1] + lateral;
          } else {
            x[j] = x[j - 1] + lateral;
            y[j] =
              y[j - 1] + shorten + ds * (side * angle[j] * 0.18 - kick * 0.21);
          }
        }
      }
    }
  }
  function advance(t, current) {
    if (now === null || t < now || t - now > 0.25) {
      reset(t, current);
      return;
    }
    const steps = Math.floor((t - now) / dt + 1e-7);
    if (steps < 1) return;
    const from = prev.slice(),
      driver = from.slice();
    for (let i = 1; i <= steps; i++) {
      for (let k = 0; k < driver.length; k++)
        driver[k] = from[k] + ((current[k] - from[k]) * i) / steps;
      now += dt;
      integrate(now, driver);
    }
  }
  let frame = -1;
  function sample(t, at) {
    const end = Math.round(t / dt);
    if (frame < 0 || end < frame) {
      frame = 0;
      reset(0, motionDriver(at(0)));
    }
    while (frame < end) {
      frame++;
      now = frame * dt;
      integrate(now, motionDriver(at(now)));
    }
    return api;
  }
  function offset(id, x, y, out = [0, 0]) {
    out[0] = out[1] = 0;
    const p = parts.get(id);
    if (!p) return out;
    const u = unit((x - p.l) / p.w),
      v = unit((y - p.t) / p.h);
    let f = p.horizontal ? (p.dir > 0 ? u : 1 - u) : v;
    if (id === "accessory") f = max(v, abs(u - 0.5) * 1.4);
    const lock = p.horizontal
      ? 0.08
      : id === "hairBack"
        ? 0.19
        : id === "skirt"
          ? 0.09
          : id === "fringe"
            ? 0.48
            : 0.22;
    f = unit((f - lock) / (1 - lock));
    if (!f) return out;
    const chain = p.chains;
    let j = 0;
    while (j < chain.length - 2 && u > chain[j + 1].u) j++;
    const a = chain[j],
      b = chain[j + 1] ?? a;
    const s = a === b ? 0 : smooth((u - a.u) / (b.u - a.u));
    const z = f * p.n,
      k = min(p.n - 1, Math.floor(z)),
      t = z - k;
    let weight = smooth(f * 3);
    if (id === "hairL" || id === "hairR")
      weight *= smooth((abs(x - rig.a.neck[0]) - 24) / 90) * 0.56;
    if (id === "fringe") weight *= 0.35;
    if (id === "accessory") weight *= 0.72;
    if (id === "hairBack") weight *= 0.68 + 0.32 * abs(2 * u - 1);
    if (id === "skirt") weight *= 0.64;
    const dx =
      (a.x[k] * (1 - t) + a.x[k + 1] * t) * (1 - s) +
      (b.x[k] * (1 - t) + b.x[k + 1] * t) * s;
    const dy =
      (a.y[k] * (1 - t) + a.y[k + 1] * t) * (1 - s) +
      (b.y[k] * (1 - t) + b.y[k + 1] * t) * s;
    out[0] = dx * weight;
    out[1] = dy * weight;
    return out;
  }
  const api = { parts, controls, advance, sample, offset };
  return api;
}
