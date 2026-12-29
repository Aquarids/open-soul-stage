import { drawConnected } from "./connected.mjs";
import { gesture } from "./gestures.mjs";
import { legProjection, drape } from "./cloth.mjs";
import { drawFlexible } from "./mesh.mjs";
import { sleeve, openSocket, wristBacking } from "./gestures.mjs";
import { legIK, fitSupport } from "./legs.mjs";
const { sin, cos, PI, atan2, hypot, min, max } = Math,
  rad = PI / 180;
const clamp = (x) => min(1, max(0, x));
const mix = (a, b, u) => a + (b - a) * u;
const smooth = (u) => u * u * (3 - 2 * u);
function rotate(p, pivot, r, to = pivot) {
  const x = p[0] - pivot[0],
    y = p[1] - pivot[1];
  return [to[0] + x * cos(r) - y * sin(r), to[1] + x * sin(r) + y * cos(r)];
}
function length(a, b) {
  return hypot(b[0] - a[0], b[1] - a[1]);
}
function angle(a, b) {
  return atan2(b[1] - a[1], b[0] - a[0]);
}
const score = [
  [0, 0, 0, 34, 42, 34, 42, 0],
  [0.6, 0, 1, 45, -61, 45, -61, 0],
  [1, -78, -7, 69, 142, 28, -40, -6],
  [1.55, -116, -5, 88, 161, 42, -41, 5],
  [2, 0, 1, 38, -32, 42, -29, 0],
  [3, 104, 7, 30, -45, 72, 151, 6],
  [3.5, 120, 5, 37, -30, 91, 161, -6],
  [4, 0, -1, 40, -36, 38, -32, 0],
  [5, -100, 8, 85, 91, 132, 164, 4],
  [6, -42, -5, 129, 155, 87, 94, -7],
  [7, 84, 7, 60, 122, 68, 136, 5],
  [7.5, 71, 3, 83, 85, 83, 85, -3],
  [8, 0, 0, 39, -76, 39, -76, 0],
  [9, 112, 9, 28, -41, 115, 145, -6],
  [10, 36, -7, 39, -35, 70, 96, 5],
  [11, -112, -9, 115, 145, 28, -41, 7],
  [12, -18, 0, 64, 63, 39, -35, -5],
  [13, 0, -3, 118, 145, 116, 145, 0],
  [14, 0, 0, 150, 183, 150, 183, 8],
  [15, 0, 1, 83, 94, 83, 94, -3],
  [16, 0, 0, 18, 18, 18, 18, 0],
  [16.6, -57, -5, 44, -47, 44, -42, -5],
  [17, -112, -9, 30, -30, 65, 142, 3],
  [18, -68, 4, 89, 106, 51, 123, 6],
  [19, 105, 9, 69, 137, 30, -30, -5],
  [20, 75, -5, 43, 111, 96, 102, -5],
  [21, -40, 0, 36, -82, 30, -88, 5],
  [22, -97, -7, 91, 141, 35, -27, 5],
  [23, 103, 7, 37, -29, 95, 143, -7],
  [24, 0, 1, 28, -85, 38, -84, 0],
  [25, -130, -8, 130, 157, 42, 28, 8],
  [26, -22, -1, 82, 81, 82, 81, 0],
  [27, 130, 8, 42, 28, 130, 157, -8],
  [28, 0, 0, 63, 153, 63, 153, 4],
  [29, -64, -6, 93, 82, 70, 188, 5],
  [30, 0, 0, 39, -77, 39, -77, 0],
  [30.55, 33, 2, 64, 53, 51, 60, -2],
  [31, 106, 6, 120, 151, 33, -37, -10],
  [32, 106, 6, 120, 151, 33, -37, -10],
];
function key(b) {
  let i = 0;
  while (i < score.length - 2 && score[i + 1][0] < b) i++;
  const a = score[i],
    z = score[i + 1],
    u = clamp((b - a[0]) / (z[0] - a[0]));
  return a.map((x, k) =>
    mix(x, z[k], 0.7 * smooth(u) + 0.3 * (1 - cos(PI * u)) * 0.5),
  );
}
const tracks = [
  [
    [2.05, 3.92, -194, 122, 108, 16],
    [6.1, 7.92, -132, 140, -104, 23],
    [8.1, 9.96, -164, 207, 166, 25],
    [12.12, 13.4, -132, 60, 46, 7],
    [14.58, 15.5, -198, 65, -46, 17],
    [18.16, 19.94, -94, 185, -72, 24],
    [20.12, 20.96, -176, 60, -8, 8],
    [22.95, 23.98, -179, 143, -117, 21],
    [26.03, 27.93, -148, 121, 96, 18],
    [30.1, 31.12, -236, 55, -18, 14],
  ],
  [
    [0.21, 1.93, 186, 128, -143, 17],
    [4.05, 5.97, 118, 150, 138, 22],
    [10.06, 12, 154, 203, -157, 25],
    [14.58, 15.5, 184, 65, 45, 18],
    [16.15, 17.94, 168, 182, 62, 27],
    [21.06, 22.88, 141, 179, 127, 23],
    [24.07, 25.95, 126, 130, -137, 17],
    [28.18, 29.97, 137, 123, 86, 20],
  ],
];
function foot(index, b, initial) {
  let x = initial;
  for (const [a, z, target, h, swing, toe] of tracks[index]) {
    if (b < a) break;
    if (b < z) {
      const u = (b - a) / (z - a),
        lift = sin(PI * u) ** 2;
      return [
        mix(x, target, smooth(u)) + swing * lift,
        h * lift,
        toe * rad * lift,
      ];
    }
    x = target;
  }
  return [x, 0, 0];
}
export function dancePose(a, time) {
  const b = min(32, max(0, time * 2));
  const [, travel, tilt, lu, lf, ru, rf, look] = key(b);
  const tail = key(max(0, b - 0.24));
  const energy = clamp((31.35 - b) * 3);
  const lift = b > 14.58 && b < 15.5 ? sin((PI * (b - 14.58)) / 0.92) * 112 : 0;
  const crouch =
    55 * max(0, 1 - Math.abs(b - 14.45) * 2) +
    48 * max(0, 1 - Math.abs(b - 15.56) * 2);
  const bob = (12 + 10 * cos(2 * PI * b) + crouch) * energy;

  const lean = tilt * rad;

  const headAngle =
    lean * 0.52 + (look + 2.7 * sin(b * PI - 0.4) * energy) * rad;
  const swing =
    rad *
    (tail[2] * -0.58 +
      (tail[1] - travel) * 0.074 +
      sin(b * PI - 0.68) * 3.4 * energy);
  const legs = ["L", "R"].map((side, i) => {
    const hp = a["hip" + side],
      kn = a["knee" + side],
      an = a["ankle" + side];
    const upper = length(hp, kn),
      lower = length(kn, an);
    const scale = (upper + lower) / 715;
    const initial = (an[0] - a.waist[0]) / scale;
    const [dx, h, toe] = foot(i, b, initial);
    const anticipated = foot(i, min(32, b + 0.19), initial)[1];
    const height = scale * (h * 0.47);
    const ankle = [a.waist[0] + dx * scale, an[1] - height - lift];
    const weight = 1 - smooth(clamp((0.4 * h + 0.6 * anticipated) / 90));
    const offset = rotate(hp, a.waist, swing * 0.26, [0, 0]);
    return {
      side,
      offset,
      upper,
      lower,
      weight,
      ankle,
      toe: (i ? 1 : -1) * toe * 0.76,
      raise: height + lift,
    };
  });
  const waist = fitSupport(
    [a.waist[0] + travel, a.waist[1] + bob - lift],
    legs,
  );
  const neck = rotate(a.neck, a.waist, lean, waist);
  const root = {
    waist,
    lean,
    neck,
    headAngle,
    swing,
    b,
    lift,
    arms: [],
    legs: [],
  };
  for (let i = 0; i < 2; i++) {
    const side = i ? "R" : "L",
      s = i ? 1 : -1;
    const sh = a["shoulder" + side],
      el = a["elbow" + side],
      wr = a["wrist" + side];
    const shoulder = rotate(sh, a.waist, lean, waist);
    const ua = rad * (i ? ru : lu),
      fa = rad * (i ? rf : lf);
    const project = (p, l, ang) => [
      p[0] + s * l * sin(ang),
      p[1] + l * cos(ang),
    ];
    const elbow = project(shoulder, length(sh, el), ua);
    const wrist = project(elbow, length(el, wr), fa);
    const twist =
      energy * (0.13 * sin(PI * b * 2 + i * 0.8) + 0.12 * sin(b * PI));
    const hand = PI / 2 - s * (fa + twist) + s * 0.8;
    root.arms.push({ side, shoulder, elbow, wrist, hand: hand - PI / 2 });
    const leg = legs[i];
    const hip = [waist[0] + leg.offset[0], waist[1] + leg.offset[1]];
    const solution = legIK(
      hip,
      leg.ankle,
      leg.upper,
      leg.lower,
      s,
      1 - leg.weight,
    );
    root.legs.push({ ...leg, hip, ...solution });
  }
  return root;
}
function stocking(c, rig, tex, side, hip, knee, ankle) {
  const thigh = rig.sprite["thigh" + side],
    calf = rig.sprite["calf" + side];
  const hp = rig.a["hip" + side],
    kn = rig.a["knee" + side],
    an = rig.a["ankle" + side];
  if (
    !rig.wardrobe?.continuousLegs ||
    !thigh ||
    !calf ||
    knee[1] <= hip[1] ||
    ankle[1] <= knee[1] ||
    kn[1] <= hp[1] ||
    an[1] <= kn[1]
  )
    return false;
  const project = legProjection(hp, kn, an, hip, knee, ankle);
  if (!project) return false;
  const split = Math.round(kn[1]);
  for (const tile of [thigh, calf]) {
    const [u, v, width, height, x, top] = tile;
    const end = tile === thigh ? split : top + height;
    for (let y = tile === thigh ? top : split; y < end; y += 6) {
      const h = min(6, end - y),
        [dx, dy] = project(x, y),
        [nx, ny] = project(x, y + h);
      c.save();
      c.transform(1, 0, (nx - dx) / h, (ny - dy) / h, dx, dy);
      const pad = min(1, top + height - y - h);
      c.drawImage(tex, u, v + y - top, width, h + pad, 0, 0, width, h + pad);
      c.restore();
    }
  }
  return true;
}
export function drawDancer(c, rig, tex, time, override, isolatedArm, dynamics) {
  const { a, sprite } = rig;
  const pose = override || dancePose(a, time);
  const expression = pose.expression;
  const { neck, waist, lean, headAngle, swing, b } = pose;
  function image(name) {
    if (name === "skirt" && rig.wardrobe?.hem) {
      const sim = {
        parts: new Set(["skirt"]),
        offset(id, x, y, out) {
          const [px, py] = drape(rig.wardrobe.hem, x, y, lean, swing);
          if (dynamics?.parts.has(id)) dynamics.offset(id, x, y, out);
          else out[0] = out[1] = 0;
          out[0] += px - x;
          out[1] += py - y;
        },
      };
      if (drawFlexible(c, rig, tex, name, sim)) return;
    }
    if (drawFlexible(c, rig, tex, name, dynamics)) return;
    const v = sprite[name];
    if (!v) return;
    const [x, y, w, h, l, t] = v;
    c.drawImage(tex, x, y, w, h, l, t, w, h);
  }
  function local(from, to, angle, fn, sx = 1, sy = 1) {
    c.save();
    c.translate(...to);
    c.rotate(angle);
    c.scale(sx, sy);
    c.translate(-from[0], -from[1]);
    fn();
    c.restore();
  }
  function bone(name, root, end, p, q) {
    const start = angle(root, end);
    c.save();
    c.translate(...p);
    c.rotate(angle(p, q));
    c.scale(length(p, q) / length(root, end), 1);
    c.rotate(-start);
    c.translate(-root[0], -root[1]);
    image(name);
    c.restore();
  }
  const connected =
    rig.wardrobe?.strip && !isolatedArm
      ? drawConnected(c, rig, tex, pose)
      : null;
  const fore = (arm) => {
    if (connected) {
      if (arm.gesture && arm.grip >= 0.5) gesture(c, arm, pose, rig, tex);
      connected("fore" + arm.side);
      return;
    }
    const { side, elbow, wrist, hand } = arm;
    const el = a["elbow" + side],
      wr = a["wrist" + side];
    if (arm.gesture && rig.sprite[arm.gesture] && rig.gestures?.[arm.gesture]) {
      if (sleeve(c, rig, tex, arm, pose)) return;
    }
    const open = rig.openHands?.[side];
    if (open && Array.isArray(open.palm) && Array.isArray(open.tip)) {
      const tilt = angle(el, wr) + PI / 2 + hand;
      arm.socket = openSocket(c, rig, tex, arm, tilt);
      arm.palm = rotate(open.palm, [0, 0], tilt, wrist);
      arm.tip = rotate(open.tip, [0, 0], tilt, wrist);
    }
    wristBacking(c, rig, tex, arm, arm.socket ?? wrist);
    local(wr, wrist, hand, () => image("hand" + side));
    bone("fore" + side, el, wr, elbow, wrist);
  };
  if (isolatedArm) {
    fore(isolatedArm);
    return pose;
  }
  local(
    a.waist,
    waist,
    dynamics ? swing * 0.48 : swing + 0.09 * sin(b * 2.5),
    () => image("tail"),
  );
  local(a.neck, neck, lean * 0.65 + headAngle * 0.35, () => image("hairBack"));
  for (const { side, hip, knee, ankle, toe } of pose.legs) {
    const hp = a["hip" + side],
      kn = a["knee" + side],
      an = a["ankle" + side];
    local(hp, hip, angle(hip, knee) - angle(hp, kn), () =>
      image("hipCap" + side),
    );
    if (!stocking(c, rig, tex, side, hip, knee, ankle)) {
      local(kn, knee, 0, () => image("joint" + side));
      bone("thigh" + side, hp, kn, hip, knee);
      bone("calf" + side, kn, an, knee, ankle);
    }
    local(an, ankle, toe, () => image("shoe" + side));
  }
  if (connected) {
    if (pose.skull)
      local(a.neck, pose.skull.neck, pose.skull.angle, () => image("neck"));
    else local(a.waist, waist, lean, () => image("neck"));
    connected("torso");
  } else {
    for (const arm of pose.arms) {
      const { side, shoulder, elbow } = arm,
        sh = a["shoulder" + side],
        el = a["elbow" + side];
      local(sh, shoulder, lean, () => image("shoulderCap" + side));
      local(el, elbow, 0, () => image("elbowCap" + side));
      bone("upper" + side, sh, el, shoulder, elbow);
    }
    local(a.waist, waist, lean, () => {
      image("neck");
      image("torso");
      image("accessory");
    });
    local(
      a.waist,
      waist,
      swing,
      () => image("skirt"),
      dynamics ? 1 : 1 + 0.038 * Math.abs(sin(PI * b)),
      1,
    );
  }
  local(a.neck, neck, headAngle, () => {
    image("head");
    for (const s of ["L", "R"])
      local(
        a.neck,
        a.neck,
        dynamics ? 0 : 0.023 * sin(b * 3 + (s === "L" ? 0 : 0.7)),
        () => image("hair" + s),
      );
    if (!rig.faceVersion) image("fringe");
    else {
      image("nose");
      image("browL");
      image("browR");
    }
    const blinks = [1.65, 4.28, 8.3, 12.4, 16.44, 20.25, 24.34, 28.35, 30.06];
    for (const side of ["L", "R"]) {
      const e = a["eye" + side];
      const lid =
        pose.eyeOpenness?.[side] ??
        (expression
          ? 1 - (side === "R" ? expression.wink : 0) - 0.03 * expression.smile
          : 1 -
            max(
              ...blinks.map((t) => clamp(1 - Math.abs(b - t) / 0.18)),
              side === "R" ? clamp((b - 30.84) * 6) : 0,
            ));
      if (lid < 0.25) image("lid" + side);
      else
        local(
          e,
          e,
          (side === "L" ? -1 : 1) *
            (rig.brows?.length ? 0 : 0.095) *
            (expression?.smile ?? 0) +
            (side === "L" ? 1 : -1) * (expression?.scowl ?? 0) * 0.155,
          () => {
            if (rig.faceVersion) {
              const [x, y, w, h, l, t] = sprite["eye" + side];
              const [ix, iy, iw, ih, il, it] = sprite["iris" + side];
              const eye =
                c.canvas.ownerDocument?.createElement("canvas") ??
                new c.canvas.constructor(w, h);
              eye.width = w;
              eye.height = h;
              const g = eye.getContext("2d");
              g.drawImage(tex, x, y, w, h, 0, 0, w, h);
              g.globalCompositeOperation = "source-atop";
              g.drawImage(
                tex,
                ix,
                iy,
                iw,
                ih,
                il - l + (pose.eyeShift?.[0] ?? 0),
                it - t + (pose.eyeShift?.[1] ?? 0),
                iw,
                ih,
              );
              c.drawImage(eye, l, t);
              return;
            }
            image("eye" + side);
            c.save();
            c.beginPath();
            const r = (a.eyeR[0] - a.eyeL[0]) * 0.39;
            c.ellipse(...e, r, r * 0.68, 0, 0, PI * 2);
            c.clip();
            if (pose.eyeShift) c.translate(...pose.eyeShift);
            image("iris" + side);
            image("pupil" + side);
            c.restore();
          },
          1,
          lid,
        );
    }
    if (rig.faceVersion) image("fringe");
    const smile = expression?.smile ?? 0,
      hush = expression?.hush ?? 0;
    const key =
      hush > 0.4
        ? "mouthHush"
        : smile > 0.32 || expression?.frown > 0.4
          ? "mouthSmile"
          : !expression && sin(PI * b + 0.5) > 0.2
            ? "mouthOpen"
            : "mouth";
    const mouthKey = pose.mouthKey ?? (sprite[key] ? key : "mouth");
    if (expression?.frown > 0.4 && mouthKey === "mouthSmile")
      local(a.mouth, a.mouth, 0, () => image(mouthKey), 1, -1);
    else image(mouthKey);
  });
  for (const arm of pose.arms) fore(arm);
  return pose;
}
