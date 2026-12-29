import { headFrame, neckInfluence, chestPoint, chestArm } from "./neck.mjs";
import { armIntent } from "./posture.mjs";
const clamp = (n, l, h) => Math.max(l, Math.min(h, n));
const smooth = (n) => ((n = clamp(n, 0, 1)), n * n * (3 - 2 * n));
const lerp = (a, b, t) => a + (b - a) * t;
function rotate(x, y, p, q, angle) {
  const dx = x - p[0],
    dy = y - p[1],
    c = Math.cos(angle),
    s = Math.sin(angle);
  return [q[0] + c * dx - s * dy, q[1] + s * dx + c * dy];
}
export function elbowBend(elbow, end, axis, radius, upper, lower, reach) {
  const turn = lower - upper,
    sign = Math.sign(turn),
    angle = Math.abs(turn);
  const tx = Math.cos(axis),
    ty = Math.sin(axis),
    start = axis + upper;
  const R = Math.max(
    radius * 1.07,
    Math.min(radius * 1.7, reach * 0.43) / Math.max(0.001, Math.tan(angle / 2)),
    Math.min(
      (reach * 0.68) / Math.max(0.001, Math.tan(angle / 2)),
      radius * 1.16,
    ),
  );
  const d = R * Math.tan(angle * 0.5);
  const cx = end[0] - d * Math.cos(start) - sign * R * Math.sin(start),
    cy = end[1] - d * Math.sin(start) + sign * R * Math.cos(start);
  return (x, y) => {
    const dx = x - elbow[0],
      dy = y - elbow[1],
      u = dx * tx + dy * ty;
    if (d < 0.01 || Math.abs(u) >= d)
      return rotate(x, y, elbow, end, u <= 0 ? upper : lower);
    const theta = start + (turn * (u + d)) / (2 * d);
    const offset =
      (dy * tx - dx * ty) *
      (1 -
        0.12 *
          Math.sin((Math.PI * (u + d)) / (2 * d)) ** 2 *
          smooth(angle / 1.4));
    const r = sign * R - offset;
    return [cx + r * Math.sin(theta), cy - r * Math.cos(theta)];
  };
}
export function wristAnchor(profile, length) {
  const candidates = profile.filter((p) => p.w > length * 0.016);
  if (!candidates.length) throw Error("没有找到腕部");
  const palm = candidates.filter((p) => {
    let run = 0;
    for (const q of candidates) {
      const d = (q.y - p.y) / length;
      if (d < 0.012) continue;
      if (d > 0.046) break;
      if (q.w > p.w * 1.12 && Math.abs(q.x - p.x) < length * 0.055) run++;
      if (run >= Math.max(2, Math.ceil(length * 0.006))) return true;
    }
    return false;
  });
  const rows = palm.length ? palm : candidates;
  return rows.reduce((a, b) => (a.w <= b.w ? a : b));
}
export function wholeLookRig(image, rig) {
  const { data, width: w, height: h } = image;
  const rows = [];
  let top = h,
    bottom = 0;
  for (let y = 0; y < h; y++) {
    const runs = [];
    let start = -1;
    for (let x = 0; x <= w; x++) {
      const opaque = x < w && data[(y * w + x) * 4 + 3] > 96;
      if (opaque && start < 0) start = x;
      if (!opaque && start >= 0) {
        if (x - start > w * 0.006) runs.push([start, x]);
        start = -1;
      }
    }
    if (runs.length) {
      top = Math.min(top, y);
      bottom = y;
    }
    rows.push(runs);
  }
  const len = bottom - top,
    at = (f) => rows[clamp(Math.round(top + f * len), 0, h - 1)];
  if (len < h * 0.65) throw Error("全身素材不完整");
  const neck = at(0.012).find(([l, r]) => l < w * 0.5 && r > w * 0.5);
  if (!neck || neck[1] - neck[0] > w * 0.17) throw Error("无法识别颈部");
  const center = (neck[0] + neck[1]) / 2;
  const { a } = rig,
    high = a.neck[1] - (a.neck[1] - rig.sprite.head[5]) * 0.046;
  const scale = (1480 - high) / len;
  let rootY = a.neck[1] + 60;
  for (let y = top + Math.ceil(len * 0.015); y < top + len * 0.11; y++) {
    const row = rows[y].find(([l, r]) => l < center && r > center);
    if (row && row[1] - row[0] > (neck[1] - neck[0]) * 1.8) {
      rootY = high + (y - top) * scale + 10;
      break;
    }
  }
  const seams = [];
  for (let row = top; row <= bottom; row++) {
    const spans = rows[row],
      body = spans.find(([l, r]) => l < center && r > center);
    if (
      !body ||
      body[1] - body[0] < len * 0.095 ||
      Math.min(center - body[0], body[1] - center) < len * 0.038
    )
      continue;
    const left = spans.filter(([, r]) => r < body[0]).at(-1),
      right = spans.find(([l]) => l > body[1]);
    if (!left || !right || (row - top) / len > 0.44) continue;
    if (body[0] - left[1] < 4 || right[0] - body[1] < 4) continue;
    seams.push({
      row,
      edge: [(body[0] + left[1]) / 2, (body[1] + right[0]) / 2],
      arms: [(spans[0][0] + left[1]) / 2, (spans.at(-1)[1] + right[0]) / 2],
    });
  }
  if (seams.length < len * 0.09) throw Error("手臂与躯干没有足够的自然间隙");
  const pit = seams[0].row,
    byY = new Map(seams.map((r) => [r.row, r]));
  const near = (y) =>
    byY.get(Math.round(y)) ??
    seams.reduce((a, b) => (Math.abs(a.row - y) < Math.abs(b.row - y) ? a : b));
  const bodyX = (x) => a.neck[0] + (x - center) * scale,
    bodyY = (y) => high + (y - top) * scale;
  const ankles = at(0.89).filter(([l, r]) => r - l > w * 0.03);
  if (ankles.length !== 2) throw Error("无法独立跟踪左右脚踝");
  const arms = [0, 1].map((i) => {
    const shoulder = a[i ? "shoulderR" : "shoulderL"];
    const joint = (f) => [
      bodyX(near(top + len * f).arms[i]),
      bodyY(top + len * f),
    ];
    const elbow = joint(0.236),
      candidates = seams
        .filter((s) => s.row >= top + len * 0.315 && s.row < top + len * 0.436)
        .map((s) => {
          const spans = rows[s.row],
            run = i ? spans.at(-1) : spans[0];
          return { y: s.row, w: run[1] - run[0], x: (run[0] + run[1]) / 2 };
        })
        .filter((v) => v.w > len * 0.016);
    const socket = wristAnchor(
      candidates.filter((p) => p.y < top + len * 0.41),
      len,
    );
    const wrist = [bodyX(socket.x), bodyY(socket.y)];
    const span = at(0.236).at(i ? -1 : 0) ?? [0, 0];
    const u = joint(0.205),
      v = joint(0.285);
    const axis = Math.atan2(v[1] - u[1], v[0] - u[0]);
    const radius = clamp(
      (span[1] - span[0]) * scale * 0.5 * Math.sin(axis),
      17,
      48,
    );
    return {
      radius,
      axis,
      shoulder,
      elbow,
      wrist,
      width: clamp(socket.w * scale * 0.94, 26, 33),
    };
  });
  const cols = 126,
    ny = 212,
    n = (cols + 1) * (ny + 1);
  const vertices = new Float32Array(n * 2),
    uv = new Float32Array(n * 2),
    weights = [],
    layers = [[], [], []];
  for (let j = 0; j <= ny; j++) {
    const y = (j * h) / ny,
      fy = (y - top) / len,
      sep = near(y);
    for (let i = 0; i <= cols; i++) {
      const x = (i * w) / cols,
        index = j * (cols + 1) + i,
        side = x < center ? 0 : 1,
        sign = side ? 1 : -1;
      const inner = (x - sep.edge[side]) * sign;
      const blend = Math.max(4, Math.min(len * 0.115, (pit - y) * 0.65));
      const arm =
        smooth(0.5 + inner / blend) *
        smooth((fy - 0.025) / 0.07) *
        (1 - smooth((fy - 0.54) / 0.055));
      const leg = smooth((fy - 0.38) / 0.13) * (1 - arm);
      weights.push({
        x: bodyX(x),
        y: bodyY(y),
        arm,
        side,
        leg,
        fy,
        neckWeight: fy < 0.14 ? neckInfluence(a, bodyX(x), bodyY(y), rootY) : 0,
      });
      uv[2 * index] = x / w;
      uv[2 * index + 1] = 1 - y / h;
      if (i < cols && j < ny)
        layers[arm > 0.35 ? 2 : leg > 0.6 ? 0 : 1].push(
          index,
          index + 1,
          index + cols + 1,
          index + 1,
          index + cols + 2,
          index + cols + 1,
        );
    }
  }
  const indices = new Uint16Array(layers.flat());
  const deform = (pose, breath = 0, follow) => {
    const skull = follow ? (follow.skull ?? headFrame(a, follow)) : undefined;
    const lean = pose.lean || 0,
      waist = pose.waist;
    const transforms = arms.map(
      ({ shoulder, elbow, wrist, axis, radius }, i) => {
        const motion = chestArm(
          a,
          skull?.chest,
          pose.arms.find((v) => v.side === (i ? "R" : "L")),
        );
        const direction = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]);
        const delta = (u, v) => Math.atan2(Math.sin(u - v), Math.cos(u - v));
        const upper = clamp(
          delta(
            direction(motion.shoulder, motion.elbow),
            direction(shoulder, elbow),
          ),
          -1.12,
          1.12,
        );
        const lower =
          upper +
          clamp(
            delta(
              direction(motion.elbow, motion.wrist),
              direction(elbow, wrist) + upper,
            ),
            -2.5,
            2.5,
          );
        const end = rotate(...elbow, shoulder, motion.shoulder, upper);
        const reach = Math.min(
          Math.hypot(elbow[0] - shoulder[0], elbow[1] - shoulder[1]),
          Math.hypot(elbow[0] - wrist[0], elbow[1] - wrist[1]),
        );
        const curve = elbowBend(elbow, end, axis, radius, upper, lower, reach);
        const length = Math.hypot(wrist[0] - elbow[0], wrist[1] - elbow[1]);
        const ux = (wrist[0] - elbow[0]) / length,
          uy = (wrist[1] - elbow[1]) / length;
        const reduction = clamp((length - 154) * 0.52 + 9, 6, 28);
        const bend = (x, y) => {
          const d = (x - elbow[0]) * ux + (y - elbow[1]) * uy;
          const shorten = reduction * smooth((d / length - 0.05) / 0.93);
          return curve(x - ux * shorten, y - uy * shorten);
        };
        const hand = bend(...wrist);
        const wristRest = direction(elbow, wrist) - Math.PI / 2;
        const intent = armIntent(
          motion,
          (pose.turn ?? 0) + (skull?.chest?.tilt ?? 0),
        );
        const relax =
          clamp((-wristRest - lower) * 0.4, -0.14, 0.14) + intent.bend * 0.6;
        const foot = pose.legs[i],
          anchor = [
            bodyX((ankles[i][0] + ankles[i][1]) / 2),
            bodyY(top + len * 0.89),
          ];
        const raised = clamp(
          (a["ankle" + (i ? "R" : "L")][1] - foot.ankle[1] - (pose.lift || 0)) /
            37,
          0,
          1,
        );
        const toe = (i ? 1 : -1) * raised * 0.084;
        return {
          shoulder,
          elbow,
          wrist,
          hand,
          bend,
          upper,
          lower,
          end,
          p: motion.shoulder,
          relax,
          anchor,
          raised,
          toe,
        };
      },
    );
    for (let k = 0; k < n; k++) {
      const { x, y, arm, leg, side, fy } = weights[k];
      let [px, py] = rotate(x, y - breath * 3 * (1 - fy), a.waist, waist, lean);
      if (skull?.chest && y < a.waist[1])
        [px, py] = chestPoint(a, skull.chest, px, py);
      const { anchor, raised, toe } = transforms[side];
      py +=
        4 *
        Math.exp(-((fy - 0.062) ** 2 / 0.0009)) *
        Math.exp(-(((x - a.neck[0]) / 55) ** 2));
      if (arm) {
        const { wrist, hand, bend, relax } = transforms[side];
        const u = bend(x, y);
        const distal = smooth((y - wrist[1] + 20) / 42);
        const v = rotate(...u, hand, hand, relax * distal);
        px = lerp(px, v[0], arm);
        py = lerp(py, v[1], arm);
      }
      if (leg) {
        const chain = pose.legs[side],
          sign = side ? 1 : -1;
        const footDelta = chain.ankle[0] - a.waist[0] - sign * 80;
        const q = smooth((fy - 0.47) / 0.4);
        const weight = smooth((fy - 0.84) / 0.07);
        const shoe = rotate(
          x,
          anchor[1] + (y - anchor[1]) * (1 - 0.035 * raised * weight),
          anchor,
          anchor,
          toe * weight,
        );
        px = lerp(px, shoe[0] + lerp(waist[0] - a.waist[0], footDelta, q), leg);
        py = lerp(
          py,
          shoe[1] +
            lerp(
              waist[1] - a.waist[1],
              chain.ankle[1] - a["ankle" + (side ? "R" : "L")][1],
              q,
            ),
          leg,
        );
      }
      const w = weights[k].neckWeight;
      if (w > 0) {
        const [hx, hy] = rotate(
          x,
          y,
          a.neck,
          skull?.neck ?? pose.neck ?? a.neck,
          skull?.angle ?? pose.headAngle ?? 0,
        );
        px = lerp(px, hx, w);
        py = lerp(py, hy, w);
      }
      const fit = rig.wardrobe?.standing;
      if (fit) {
        const scale = lerp(
          lerp(fit.chest, fit.hip, smooth((fy - 0.2) / 0.18)),
          1,
          smooth((fy - 0.5) / 0.18),
        );
        px += (side ? 1 : -1) * fit.stance * leg * smooth((fy - 0.45) / 0.25);
        px += (px - waist[0]) * (scale - 1) * smooth(fy / 0.1);
      }
      vertices[k * 2] = (px - 512) / 1024;
      vertices[k * 2 + 1] = (768 - py) / 1024;
    }
    return { indices, vertices, uv };
  };
  const widths = seams
    .filter((s) => (s.row - top) / len > 0.25)
    .map(({ row }) => {
      const torso = rows[row].find(([l, r]) => l < center && r > center);
      return Math.max(center - torso[0], torso[1] - center) * scale;
    })
    .sort((a, b) => a - b);
  if (widths.length)
    deform.clearance =
      widths[Math.floor(widths.length * 0.9)] +
      Math.max(...arms.map((a) => a.width)) * 1.16;
  return deform;
}
