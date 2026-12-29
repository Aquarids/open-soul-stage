import { sideLength } from "./side-binding.mjs";
import { turnGrid, turnVertex, fitHairY } from "./turn-fit.mjs";
import { legSection } from "./rear-fit.mjs";
import { followSleeve } from "./sleeve.mjs";
import { strideClock } from "./stride.mjs";
import {
  angles,
  bearing,
  turnSample,
  turnLead,
  turnScale,
  turnSpeed,
} from "./turn.mjs";
const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const tau = 2 * Math.PI;
function grid(sheet, index, cols = 8, rows = 24) {
  const [l, t, r, b, c, foot] = sheet.frames[index],
    uv = [],
    indices = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      uv.push(l + ((r - l) * i) / cols, 1 - t - ((b - t) * j) / rows);
      const p = j * (cols + 1) + i;
      if (j < rows && i < cols)
        indices.push(p, p + 1, p + cols + 2, p, p + cols + 2, p + cols + 1);
    }
  const vertices = new Float32Array(uv.length);
  return {
    vertices,
    uv: new Float32Array(uv),
    indices: new Uint16Array(indices),
    texture: sheet.texture,
    aspect: ((r - l) * sheet.aspect) / (b - t),
    center: (c - l) / (r - l),
    floor: (foot - t) / (b - t),
    deform(sign, project) {
      let p = 0;
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i <= cols; i++) {
          const [x, y] = project(i / cols, j / rows);
          vertices[p++] = (sign * x) / 1024;
          vertices[p++] = (768 - y) / 1024;
        }
    },
  };
}
function overlap(sheet, v) {
  return (
    Math.max(0, 800 - (sheet.frames[2][6] ?? sheet.hem ?? 838)) *
    (1 - smooth(v / 0.32))
  );
}
function gesture(body, i) {
  const arm = body?.arms?.[i];
  if (!arm) return [0, 0];
  const sign = i ? 1 : -1;
  const tilt = (a, b) => Math.atan2((b[0] - a[0]) * sign, b[1] - a[1]);
  return [
    Math.max(0, Math.min(1.65, tilt(arm.shoulder, arm.elbow) - 0.18)),
    Math.max(0, Math.min(2.75, tilt(arm.elbow, arm.wrist) - 0.14)),
  ];
}
function hinge(distance, radius) {
  if (Math.abs(distance) >= radius) return Math.max(0, distance);
  return (distance + radius) ** 2 / (4 * radius);
}
function armPoint(w, y, upper, fore) {
  const blend = smooth((y - 155) / 100),
    a = upper + (fore - upper) * blend;
  const second = hinge(y - 205, 52),
    first = y - second;
  return [
    w * Math.cos(a) + first * Math.sin(upper) + second * Math.sin(fore),
    -w * Math.sin(a) + first * Math.cos(upper) + second * Math.cos(fore),
  ];
}
function spread(sheet, v) {
  if (sheet.frames[2][7]) {
    const [, , , , , , , head, chest, skirt] = sheet.frames[2];
    return (
      head +
      (chest - head) * smooth((v - 0.27) / 0.13) +
      (skirt - chest) * smooth((v - 0.57) / 0.22)
    );
  }
  const hair = sheet.frames[0][9] ?? 1,
    waist = sheet.frames[0][10] ?? 1;
  return (
    1 +
    (hair - 1) * smooth((v - 0.28) / 0.16) * (1 - smooth((v - 0.67) / 0.21)) +
    (waist - 1) * smooth((v - 0.69) / 0.21)
  );
}
function sleeveLayers(sheet, arms, rows) {
  const frame = sheet.frames[1];
  if (frame.length < 17)
    return { layers: arms.map((a) => [a]), update: () => {} };
  const layers = arms.map((arm) => {
    const layer = (start) =>
      grid(
        {
          ...sheet,
          frames: [[...frame.slice(start, start + 4), frame[4], frame[5]]],
        },
        0,
        8,
        rows,
      );
    return [layer(6), arm, layer(10)];
  });
  const cuff = { line: frame[14], long: frame[16] };
  return {
    layers,
    update(i, rotation) {
      const [lining, arm, cloth] = layers[i];
      followSleeve(arm, lining, cloth, rows, 8, 540, cuff, rotation);
    },
  };
}
export function rearRig(sheet) {
  const stride = sheet.frames[2][7];
  const length = stride ? sheet.frames[2][6] - 38 : 800;
  const torso = grid(sheet, 0, 20, 24),
    tail = sheet.frames[3] && grid(sheet, 3),
    arms = [grid(sheet, 1), grid(sheet, 1)],
    legs = [grid(sheet, 2), grid(sheet, 2)];
  if (sheet.sole) for (const leg of legs) leg.floor = sheet.sole;
  const extra = sheet.frames[0].slice(12);
  const jacket =
    extra.length === 7
      ? grid({ ...sheet, frames: [[...extra.slice(0, 4), 0, 0]] }, 0, 16, 24)
      : null;
  const cloth = sleeveLayers(sheet, arms, 24),
    draw = [
      ...legs,
      ...(tail ? [tail] : []),
      ...cloth.layers.flat(),
      ...(jacket ? [jacket] : []),
      torso,
    ];
  const [, , , , , , shoulder = 151, stance = 86, tailSize = 490] =
    sheet.frames[0];
  const rest = stride
    ? Math.asin(clamp((sheet.frames[2][11] - shoulder) / 388))
    : 0;
  return (phase, strength, _sign, time, body) => {
    const wave = Math.sin(phase * tau),
      shift = wave * strength * 18 + Math.sin(time * 1.4) * 4;
    const hip =
      726 + 8 * strength * Math.cos(2 * tau * phase) - (body?.lift ?? 0);
    const head = body?.headAngle ?? 0.021 * Math.sin(time * 0.93),
      lean = body?.lean ?? 0;
    const breath = 4 * Math.sin(time * 1.8);
    jacket?.deform(1, (u, v) => {
      const x = (u - 0.5) * extra[6],
        y =
          extra[4] +
          v * extra[5] +
          ((sheet.frames[2][6] ?? sheet.hem ?? 838) - 838) * smooth(v);
      return [
        x + shift + lean * (400 - y),
        hip - 688 + y + breath * (1 - y / 800) + lean * x,
      ];
    });
    torso.deform(1, (u, v) => {
      const x = (u - 0.5) * length * torso.aspect * spread(sheet, v),
        hair = smooth((Math.abs(u - 0.5) - 0.12) * 4) * v;
      const tilt = head * smooth((0.53 - v) * 4) + lean;
      return [
        x +
          shift +
          tilt * (400 - 800 * v) +
          hair * 14 * Math.sin(time * 2 - v * 3),
        hip - (jacket ? 720 : 688) + length * v + breath * (1 - v) + tilt * x,
      ];
    });
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1,
        leg = legs[i],
        arm = arms[i];
      const step = Math.max(0, s * wave) * strength,
        lift = step * step * 83;
      leg.deform(s, (u, v) => {
        const section = !stride && sheet.legFit && legSection(sheet.legFit, v);
        const depth = 1 + step * 0.048 * smooth(v * 2);
        return [
          56 -
            (sheet.frames[2][6] ? 28 * (1 - smooth(v / 0.22)) : 0) -
            overlap(sheet, v) * 0.26 +
            ((section?.center ?? stance) - 56) * smooth((v - 0.07) / 0.3) +
            (u - leg.center) *
              leg.aspect *
              754 *
              (sheet.frames[2][10] ?? 1) *
              depth *
              (section
                ? 0.8 + (section.width - 0.8) * smooth(v / 0.18)
                : 0.8 + 0.2 * smooth(v / 0.26)) +
            s * shift * (1 - v) +
            step * 10 * Math.sin(Math.PI * v),
          hip -
            overlap(sheet, v) +
            ((1480 - (body?.lift ?? 0) - hip) * v) / leg.floor -
            lift * smooth((v - 0.18) * 1.3),
        ];
      });
      const [upper, fore] = gesture(body, 1 - i),
        swing = s * wave * strength;
      arm.deform(s, (u, v) => {
        const [x, y] = armPoint(
          (u - arm.center) * arm.aspect * (stride ? 450 : 535),
          (sheet.frames[1][18] ?? (stride ? 490 : 535)) * v - 55,
          (stride ? rest + 0.04 : 0.15) + upper + 0.04 * swing,
          (stride ? rest - 0.04 : 0.08) + fore + 0.04 * Math.sin(time * 1.9),
        );
        return [
          s * shift + shoulder + x,
          hip -
            (stride ? 335 : 275) +
            y * (1 + swing * 0.067) +
            breath * 0.4 +
            s * lean * 155,
        ];
      });
      cloth.update(i, upper + swing * 0.1);
    }
    const direction = sheet.frames[3]?.[6] ?? 1;
    tail?.deform(direction, (u, v) => [
      direction * shift +
        (u - 0.12) * tail.aspect * tailSize +
        v * (15 * Math.sin(time * 1.7) + wave * strength * 24),
      hip + 25 + v * tailSize + v * 16 * Math.sin(time * 2.2),
    ]);
    return draw;
  };
}

export function sideRig(sheet) {
  const stride = sheet.frames[2][7];
  const axis = stride
    ? (sheet.frames[0][4] - sheet.frames[0][0]) /
      (sheet.frames[0][2] - sheet.frames[0][0])
    : 0.69;
  const span = stride ? sheet.frames[2][6] - 38 : 800;
  const tail = sheet.frames[3] && grid(sheet, 3),
    torso = grid(sheet, 0, 16),
    arms = [grid(sheet, 1), grid(sheet, 1)],
    legs = [grid(sheet, 2, 8, 32), grid(sheet, 2, 8, 32)];
  const cloth = sleeveLayers(sheet, arms, 24),
    draw = [
      ...(tail ? [tail] : []),
      ...cloth.layers[0],
      legs[0],
      legs[1],
      torso,
      ...cloth.layers[1],
    ];
  if (sheet.sole) for (const leg of legs) leg.floor = sheet.sole;
  const stagger = sheet.frames[0][6] ?? 33,
    shoulderOffset = sheet.frames[0][11] ?? 0;
  const [armX, headX = 0, headY = 0] = sheet.frames[0].slice(12);
  const influence = (v) => 1 - smooth((v - 0.32) / 0.23);
  return (phase, strength, sign, time, body) => {
    const bob = strength * 9 * (1 + Math.cos(2 * tau * phase)),
      breath = 3 * Math.sin(time * 1.8),
      hip = 726 + bob - (body?.lift ?? 0);
    const sway =
      Math.sin(time * 2.4) * 5 + strength * 10 * Math.sin(tau * phase);
    const fit = !stride && sheet.fits?.[0];
    torso.deform(sign, (u, v) => [
      (u - axis) * span * torso.aspect * spread(sheet, v) +
        headX * influence(v) +
        (body?.headAngle ?? 0) * 185 * smooth((0.52 - v) * 4) +
        smooth((0.55 - u) * 2) * v * sway,
      hip -
        688 +
        span * v +
        headY * influence(v) * smooth(v / 0.32) +
        (stride ? 0 : (sheet.frames[2][6] ?? sheet.hem ?? 838) - 838) *
          smooth((v - 0.55) / 0.45) +
        breath * (1 - v) -
        (fit ? (32 + 800 * fit.top) * (1 - smooth((v - 0.32) / 0.68)) : 0) +
        (fit
          ? fitHairY(fit, (u - 0.69) * 800 * torso.aspect, v * 800) - v * 800
          : 0),
    ]);
    tail?.deform(sign, (u, v) => [
      -86 + (u - 0.88) * 475 * tail.aspect + v * sway * 2,
      hip - 66 + 475 * v + v * 18 * Math.sin(time * 2.2),
    ]);
    for (const i of [0, 1]) {
      const leg = legs[i],
        arm = arms[i],
        p = (phase + i * 0.5) % 1;
      const x =
        (i ? -stagger : stagger) * strength +
        strength * 108 * (1 - 4 * p + 4 * smooth(2 * p - 1));
      const lift = strength * 88 * Math.sin(Math.PI * clamp(2 * p - 1)) ** 2;
      const y = 1375 - lift - hip - (body?.lift ?? 0),
        d = Math.hypot(x, y),
        bend = Math.sqrt(Math.max(0, 326 ** 2 - (d * d) / 4));
      const kx = x / 2 + ((bend * y) / d) * strength,
        ky = y / 2 - ((bend * x) / d) * strength;
      const upper = Math.atan2(kx, ky),
        lower = Math.atan2(x - kx, y - ky);
      leg.deform(sign, (u, v) => {
        const t = v / 0.862,
          a = upper + (lower - upper) * smooth((t - 0.4) * 5);
        const angle = a * (1 - smooth((t - 0.65) / 0.25));
        const w =
          (u - leg.center) * leg.aspect * 754 * (sheet.frames[2][10] ?? 1);
        const span = clamp(t) * 2,
          g = hinge(span - 1, 0.22),
          f = span - g;
        return [
          kx * f + (x - kx) * g + w * Math.cos(angle),
          hip -
            overlap(sheet, v) +
            ky * f +
            (y - ky) * g -
            w * Math.sin(angle) +
            (Math.max(0, t - 1) * 105) / (leg.floor / 0.862 - 1),
        ];
      });
      const swing =
        -strength * 0.35 * Math.cos(p * tau) + 0.025 * Math.sin(time * 2);
      const [up, fore] = gesture(body, sign > 0 ? 1 - i : i);
      const length = stride ? 490 : sideLength(sheet.frames[1]);
      arm.deform(sign, (u, v) => {
        const w = (u - arm.center) * 530 * arm.aspect;
        const y = v * length;
        const pivot = 62;
        const rootX = armX ?? -6;
        const rootY = hip - 316 + shoulderOffset;
        const f = smooth((y - 70) / 95);
        const tv = (372 + shoulderOffset + y) / 800;
        const tu = 0.69 + (rootX + w) / (800 * torso.aspect);
        const anchorX =
          (rootX + w) * spread(sheet, tv) +
          headX * influence(tv) +
          (body?.headAngle ?? 0) * 185 * smooth((0.52 - tv) * 4) +
          smooth((0.55 - tu) * 2) * tv * sway;
        const anchorY =
          rootY +
          y +
          headY * influence(tv) +
          breath * (1 - tv) -
          (fit ? (32 + 800 * fit.top) * (1 - smooth((tv - 0.32) / 0.68)) : 0) +
          (fit ? fitHairY(fit, rootX + w, tv * 800) - tv * 800 : 0);
        const [dx, dy] = armPoint(
          w,
          y - pivot,
          up * 0.67 + swing,
          fore * 0.72 + swing + 0.08,
        );
        return [
          anchorX + (rootX + dx - anchorX) * f,
          anchorY + (rootY + pivot + dy + breath * 0.4 - anchorY) * f,
        ];
      });
      cloth.update(i, up + swing);
    }
    return draw;
  };
}
export function createProfileMotion(sheets) {
  const counts = [sheets[1].frames.length, sheets[2].frames.length];
  const rear = sheets[4] ? rearRig(sheets[4]) : null,
    side = sideRig(sheets[3]),
    poses = sheets
      .slice(0, 3)
      .map((s, i) =>
        s.frames
          .slice(0, i ? s.frames.length : 3)
          .map((_, j) =>
            i && s.frames.length >= 12
              ? grid(s, j, 1, 1)
              : s.fits?.[j]
                ? grid(s, j, ...turnGrid)
                : grid(s, j, 2, 8),
          ),
      );
  let angle = 0,
    target = 0,
    from = 0,
    start = 0,
    lead = 0,
    restUntil = -1;
  return ({
    now,
    facing,
    path,
    elapsed = 0,
    distance = 0,
    settle,
    reduced,
    destination,
    body,
  }) => {
    const away = destination === "window" || destination === "far";
    const toward = destination === "center" || destination === "near";
    const cross = (away || toward || distance) && elapsed > 0 && elapsed < 3.12;
    const desired = cross
      ? away
        ? 180
        : toward
          ? 0
          : Math.sign(distance) * 90
      : (angles[facing] ?? 0);
    if (target !== desired) {
      from = angle;
      lead = settle && Math.abs(from % 360) < 0.01 && !reduced ? turnLead : 0;
      start = now;
      target = desired;
    }
    const age = now - start;
    angle = reduced
      ? target
      : bearing(
          from,
          target,
          Math.max(0, age - lead) /
            (counts.some((n) => n >= 12) || sheets[1].fits
              ? turnScale
              : 1 / turnSpeed),
        );
    const { sheet, frame, mirror } = turnSample(angle, counts);
    if (settle) {
      if (sheet || frame) restUntil = now + 0.08;
      settle(
        !reduced &&
          (sheet ||
            frame ||
            now < restUntil ||
            (lead > 0 && age <= lead + 0.04)),
      );
    }
    if (!sheet && !frame) return null;
    if (!sheet && frame === 2 && rear) {
      const walking = cross && away && !reduced;
      const strength = walking
        ? smooth((elapsed - 0.88) / 0.22) * smooth((3.12 - elapsed) / 0.22)
        : 0;
      return rear(
        strideClock(elapsed).progress * 3,
        strength,
        1,
        reduced ? 0 : now,
        body,
      );
    }
    if (!sheet && frame === 1) {
      const t = cross ? Math.max(0, elapsed - 0.88) : path.elapsed;
      const stride = Math.min(1, Math.abs(distance) / (3 * 432));
      const weight = reduced
        ? 0
        : cross
          ? Math.sqrt(stride) * smooth(t / 0.2) * smooth((3.12 - elapsed) / 0.2)
          : path.walking
            ? smooth(t / 0.2) * smooth((path.remaining ?? Infinity) / 0.2)
            : 0;
      return side(
        cross ? 3 * strideClock(elapsed).progress : t * 0.66,
        weight,
        mirror,
        reduced ? 0 : now,
        body,
      );
    }
    const pose = poses[sheet][frame];
    if (sheet && counts[sheet - 1] >= 12) {
      const [, top, , bottom, , , crown, targetHeight = 1474, sole = 1480] =
        sheets[sheet].frames[frame];
      const span = pose.floor - ((crown ?? top) - top) / (bottom - top);
      const height = targetHeight / span;
      pose.deform(mirror, (u, v) => [
        (u - pose.center) * pose.aspect * height,
        sole + (v - pose.floor) * height,
      ]);
      return [pose];
    }
    const h =
      (1442 + (sheet === 1 ? 30 * (1 - smooth((frame + 1) / 10)) : 0)) /
      pose.floor;
    const fit = sheets[sheet].fits?.[frame];
    const [, hx = 0, hy = 0, skull = hx, scale = 1] =
      sheets[3].frames[0].slice(12);
    const facingSide = Math.sin((angle * Math.PI) / 180) ** 2;
    const align = ([x, y]) => {
      const blend = facingSide * (1 - smooth((y - 300) / 190));
      return [
        x + skull * blend,
        y +
          (hy + (scale - 1) * Math.max(0, y - 38)) *
            blend *
            smooth((y - 38) / 245),
      ];
    };
    if (fit) {
      const phase =
        Math.abs(((((angle + 180) % 360) + 360) % 360) - 180) / 9 -
        (frame + 1 + (sheet - 1) * 10);
      pose.deform(mirror, (u, v) => align(turnVertex(fit, pose, u, v, phase)));
      return [pose];
    }
    pose.deform(mirror, (u, v) =>
      align([
        (u - pose.center) * pose.aspect * h,
        1480 +
          (v - pose.floor) * h +
          (!sheet && !reduced ? 3 * Math.sin(now * 1.8) * (1 - v) : 0),
      ]),
    );
    return [pose];
  };
}
export function installProfile(core) {
  let active = null,
    motion;
  const originals = {},
    slots = [],
    count = core.getDrawableCount?.() ?? 0,
    masks = core.getDrawableMaskCounts?.();
  const used = new Set();
  core.getDrawableMasks?.()?.forEach((ids, i) => {
    for (let k = 0; k < masks[i]; k++) used.add(ids[k]);
  });
  for (let i = 0; i < count && slots.length < 11; i++)
    if (!masks?.[i] && !used.has(i) && !core.getDrawableBlendMode?.(i))
      slots.push(i);
  const order = Int32Array.from({ length: count }, (_, i) => i);
  const getters = {
    getDrawableVertices: (m) => m.vertices,
    getDrawableTextureIndex: (m) => m.texture,
    getDrawableVertexCount: (m) => m.vertices.length / 2,
    getDrawableVertexIndices: (m) => m.indices,
    getDrawableVertexIndexCount: (m) => m.indices.length,
    getDrawableVertexUvs: (m) => m.uv,
    getDrawableCulling: () => false,
    getDrawableOpacity: () => 1,
    getDrawableDynamicFlagIsVisible: (m) => !!m,
    getDrawableRenderOrders: () => order,
  };
  if (slots.length >= 6)
    for (const [name, get] of Object.entries(getters)) {
      const fn = core[name];
      if (!fn) continue;
      originals[name] = fn;
      core[name] = function (i) {
        if (active) {
          const m = active[slots.indexOf(i)];
          if (
            m ||
            name === "getDrawableDynamicFlagIsVisible" ||
            name === "getDrawableRenderOrders"
          )
            return get(m);
        }
        return fn.apply(this, arguments);
      };
    }
  return {
    update(assets) {
      active = null;
      if (assets?.profile && assets.orientation && slots.length >= 6) {
        motion ??= createProfileMotion(assets.profile);
        active = motion({
          ...assets.orientation,
          settle: assets.performer
            ? (value) => {
                assets.turnRest = value;
              }
            : undefined,
        });
        if (active?.length > slots.length) active = null;
      }
    },
    dispose() {
      Object.assign(core, originals);
    },
  };
}
