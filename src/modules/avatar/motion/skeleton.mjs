const { sin, cos, atan2, hypot, PI, min, max, sqrt } = Math;
const clamp = (x, l, h) => Math.max(l, Math.min(h, x));
const lerp = (a, b, t) => a + (b - a) * t;
const offset = ([x, y], angle, length) => [
  x + length * cos(angle),
  y + length * sin(angle),
];
export const wrap = (r) => atan2(sin(r), cos(r));
export function faceFrame(a, neck, angle) {
  const world = ([x, y]) => {
    const u = x - a.neck[0],
      v = y - a.neck[1];
    return [
      neck[0] + u * cos(angle) - v * sin(angle),
      neck[1] + u * sin(angle) + v * cos(angle),
    ];
  };
  const measured =
    a.features &&
    Object.fromEntries(
      Object.entries(a.features).map(([k, p]) => [k, world(p)]),
    );
  const left = world(a.eyeL),
    right = world(a.eyeR),
    mouth = world(a.mouth);
  const center = left.map((v, i) => (v + right[i]) / 2);
  const axis = atan2(right[1] - left[1], right[0] - left[0]);
  const span = hypot(right[0] - left[0], right[1] - left[1]);
  const at = (x, y) => [
    mouth[0] + span * (cos(axis) * x - sin(axis) * y),
    mouth[1] + span * (sin(axis) * x + cos(axis) * y),
  ];
  return {
    left,
    right,
    center,
    mouth,
    axis,
    span,
    at,
    measured,
    nose: measured?.nose ?? center.map((v, i) => lerp(v, mouth[i], 0.58)),
    brow: measured
      ? measured.browL.map((v, i) => (v + measured.browR[i]) / 2)
      : offset(center, axis - PI / 2, span * 0.45),
  };
}

export function solveGesture({
  face,
  shoulder,
  upper,
  lower,
  side,
  pointing,
  k,
  phase,
  bindAngle,
  anchors,
}) {
  const s = side === "R" ? 1 : -1,
    kind = pointing ? "point" : "paw";
  const handLength =
    face.span * (pointing ? hypot(0.14, 1.28) : hypot(0.16, 0.95));
  const target = pointing
    ? face.mouth
    : face.at(s * 1.33, 0.01 + 0.055 * sin(phase * 2));
  const localAngle = (pt) =>
    atan2(
      pt[1] - anchors.wrist[1],
      s * (pt[0] - anchors.wrist[0]) * (anchors.stretch ?? 1),
    );
  const palmOffset =
    Array.isArray(anchors?.palm) &&
    anchors.palm.length === 2 &&
    anchors.palm.every(Number.isFinite)
      ? clamp(
          wrap(localAngle(anchors.palm) - localAngle(anchors.tip)),
          -0.2,
          0.2,
        )
      : 0;
  const targetAngle =
    -PI / 2 + face.axis - s * (pointing ? 0.15 : 0.085) - palmOffset;
  const goal = offset(target, targetAngle, -handLength);
  const dx = goal[0] - shoulder[0],
    dy = goal[1] - shoulder[1];
  let best;
  for (let deg = -12; deg <= 12; deg++) {
    const angle = targetAngle + palmOffset + (deg * PI) / 180;
    const dot = dx * cos(angle) + dy * sin(angle);
    const discriminant = upper ** 2 - dx ** 2 - dy ** 2 + dot ** 2;
    if (discriminant < 0) continue;
    const reach = min(lower, dot + sqrt(discriminant));
    if (reach < lower * 0.5 || reach < dot - sqrt(discriminant)) continue;
    const e = offset(goal, angle, -reach);
    const u = hypot(e[0] - shoulder[0], e[1] - shoulder[1]);
    if (e[1] <= shoulder[1]) continue;
    const lateral = (s * (e[0] - shoulder[0])) / upper;
    const cost =
      (1 - u / upper) ** 2 +
      (1 - reach / lower) ** 2 +
      ((lateral - (pointing ? -0.16 : 0.17)) * 0.55) ** 2 +
      0.00012 * deg ** 2;
    if (!best || cost < best.cost) best = { cost, e, reach, angle };
  }
  const end = best?.e ?? [shoulder[0], shoulder[1] + upper];
  const bend = lerp(
    0.22,
    atan2(s * (end[0] - shoulder[0]), end[1] - shoulder[1]),
    k,
  );
  const elbow = offset(
    shoulder,
    PI / 2 - s * bend,
    lerp(upper, hypot(end[0] - shoulder[0], end[1] - shoulder[1]), k),
  );
  const initial = PI / 2 - s * 0.19;
  const final = best?.angle ?? atan2(goal[1] - end[1], goal[0] - end[0]);
  const theta = lerp(initial, final + (s < 0 ? 2 * PI : 0), k);
  const wrist = offset(elbow, theta, lerp(lower, best?.reach ?? lower, k));
  const turn = clamp((k - 0.5) * 2, 0, 1);
  const flex =
    clamp(wrap(targetAngle + palmOffset - final), -PI / 15, PI / 15) *
    turn *
    turn *
    (3 - 2 * turn);
  const palmAngle = theta + flex - palmOffset;
  const elbowZ = sqrt(
    max(
      0,
      upper ** 2 - hypot(elbow[0] - shoulder[0], elbow[1] - shoulder[1]) ** 2,
    ),
  );
  const wristZ =
    elbowZ +
    sqrt(
      max(0, lower ** 2 - hypot(wrist[0] - elbow[0], wrist[1] - elbow[1]) ** 2),
    );
  const grip = clamp((k - 0.32) / 0.32, 0, 1);
  return {
    side,
    shoulder,
    elbow,
    elbowZ,
    wrist,
    wristZ,
    hand: theta - bindAngle,
    grip: grip * grip * (3 - 2 * grip),
    gesture: k > 0.32 ? kind : "",
    size: face.span,
    palmAngle,
    flex,
    handLength,
    target,
    contact: k > 0.999,
  };
}
export function handChain(arm) {
  const wrist = arm.socket ?? arm.wrist;
  const angle =
    arm.palmAngle ?? atan2(wrist[1] - arm.elbow[1], wrist[0] - arm.elbow[0]);
  const length =
    arm.handLength ??
    hypot(wrist[1] - arm.elbow[1], wrist[0] - arm.elbow[0]) * 0.6;
  return {
    wrist,
    palm: arm.palm ?? offset(wrist, angle, length * 0.45),
    tip: arm.tip ?? offset(wrist, angle, length),
  };
}
export function drawGuides(ctx, pose) {
  const { face, arms, legs, neck, waist } = pose;
  if (!face) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  function chain(color, points, width = 3) {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(...p);
    ctx.strokeStyle = "#111a32cf";
    ctx.lineWidth = width + 2.5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(...p, width * 1.55, 0, 2 * PI);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = "#111a32";
      ctx.stroke();
    }
  }
  const body = "#46f1dd",
    hand = "#ffcf62",
    features = "#ff98ca";
  chain(body, [neck, waist]);
  chain(body, [arms[0].shoulder, arms[1].shoulder]);
  chain(body, [legs[0].hip, waist, legs[1].hip]);
  for (const leg of legs) chain(body, [leg.hip, leg.knee, leg.ankle]);
  for (const arm of arms) {
    const { wrist, palm, tip } = handChain(arm);
    chain(body, [neck, arm.shoulder, arm.elbow, wrist]);
    chain(hand, [wrist, palm, tip], 2.7);
  }
  const line = (origin, v) => [
    offset(origin, face.axis, -face.span * v),
    origin,
    offset(origin, face.axis, face.span * v),
  ];
  if (face.measured) {
    drawFaceGuides(ctx, face.measured);
    ctx.restore();
    return;
  }
  chain(features, [face.brow, face.center, face.nose, face.mouth, neck], 2);
  chain(features, [face.left, face.center, face.right], 2);
  chain(features, line(face.brow, 0.78), 1.6);
  chain(features, line(face.mouth, 0.3), 1.6);
  ctx.restore();
}

export function drawFaceGuides(c, p) {
  c.save();
  c.lineWidth = 0.85;
  c.lineJoin = "round";
  const line = (color, ...points) => {
    c.beginPath();
    c.strokeStyle = color;
    for (const [x, y] of points) c.lineTo(x, y);
    c.stroke();
  };
  const mid = (p.eyeL[0] + p.eyeR[0]) / 2,
    span = p.eyeR[0] - p.eyeL[0];
  const axis = "#53f6d9dd",
    features = "#ffca64ee";
  c.setLineDash([3, 2]);
  for (const [, y] of [p.browL, p.eyeL, p.nose, p.mouth, p.chin])
    line(axis, [mid - span * 1.28, y], [mid + span * 1.28, y]);
  line(axis, [mid, p.browL[1] - span * 0.36], [mid, p.chin[1] + span * 0.08]);
  c.setLineDash([]);
  line(features, p.cheekL, p.jawL, p.chin, p.jawR, p.cheekR);
  for (const side of ["L", "R"]) {
    const outer = p["outer" + side],
      inner = p["inner" + side];
    line(features, outer, p["upper" + side], inner, p["lower" + side], outer);
  }
  line(features, p.cornerL, p.mouth, p.cornerR);
  c.fillStyle = "#ff5a95";
  for (const [x, y] of Object.values(p)) {
    c.beginPath();
    c.arc(x, y, 1.45, 0, 2 * Math.PI);
    c.fill();
  }
  c.restore();
}
