import { neckInfluence, chestPoint, chestArm } from "./neck.mjs";
import { followSleeve } from "./sleeve.mjs";
import { paintMesh } from "./raster.mjs";
import { restPose } from "./rest.mjs";

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
function surface(texture, rect, cols, rows) {
  const [left, top, w, h] = rect,
    uv = [],
    indices = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const n = j * (cols + 1) + i;
      uv.push(
        (left + 0.5 + ((w - 1) * i) / cols) / 2048,
        1 - (top + 0.5 + ((h - 1) * j) / rows) / 2048,
      );
      if (j < rows && i < cols)
        indices.push(n, n + 1, n + cols + 1, n + 1, n + cols + 2, n + cols + 1);
    }
  return {
    texture,
    vertices: new Float32Array(uv.length),
    uv: new Float32Array(uv),
    indices: new Uint16Array(indices),
    cols,
    rows,
  };
}
function point(mesh, n, x, y) {
  mesh.vertices[n] = (x - 512) / 1024;
  mesh.vertices[n + 1] = (768 - y) / 1024;
}
export function restingArm(rig, side, motion) {
  const rest = restPose(rig.a, rig.bounds)[side],
    shoulder = rig.a["shoulder" + side];
  const elbow = motion?.["upper" + side]?.(...rest.elbow) ?? rest.elbow;
  const wrist = motion?.["fore" + side]?.(...rest.wrist) ?? rest.wrist;
  return { shoulder, elbow, wrist, side };
}
function bend(mesh, arm, rig, grip) {
  const { shoulder: a, elbow: b, wrist: c } = arm;
  const ab = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
    bc = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
  const ax = (b[0] - a[0]) / ab,
    ay = (b[1] - a[1]) / ab,
    bx = (c[0] - b[0]) / bc,
    by = (c[1] - b[1]) / bc;
  const dot = Math.max(-1, Math.min(1, ax * bx + ay * by)),
    radius = Math.min(ab * 0.56, bc * 0.58, Math.min(58, 34 + 10 * dot));
  const flip = arm.side === "L" ? -1 : 1;
  const [left, top, w, h] =
    grip && rig.wardrobe.gripStrip
      ? rig.wardrobe.gripStrip
      : rig.wardrobe.strip;
  const joint = rig.wardrobe.wrist ?? { y: 433, center: w / 2 };
  const end = grip ? joint.y + (rig.wardrobe.long ? 10 : 4) : h;
  const scale = Math.min(
    1.12,
    Math.max(0.74, (ab + bc) / (400 * (rig.bounds?.armReach ?? 1))),
  );
  for (let j = 0; j <= mesh.rows; j++) {
    const v = (end * j) / mesh.rows,
      d =
        v < 245
          ? ((v - 245) * ab) / 197
          : v <= joint.y
            ? ((v - 245) * bc) / (joint.y - 245)
            : bc +
              ((v - joint.y) * Math.min(1.15, bc / 188) * 107) / (h - joint.y);
    const t = clamp((d + radius) / (2 * radius)),
      u = 1 - t;
    let x =
      b[0] +
      Math.min(0, d + radius) * ax +
      Math.max(0, d - radius) * bx +
      radius * (t * t * bx - u * u * ax);
    let y =
      b[1] +
      Math.min(0, d + radius) * ay +
      Math.max(0, d - radius) * by +
      radius * (t * t * by - u * u * ay);
    const turn = Math.atan2(ax * by - ay * bx, dot);
    const a0 = Math.atan2(ay, ax) + turn * t;
    const nx = Math.sin(a0),
      ny = -Math.cos(a0);
    const bias = 4 * t * t * u * u * radius;
    x += bias * (ax - bx);
    y += bias * (ay - by);
    const center =
      w / 2 +
      ((rig.wardrobe.long && grip
        ? (joint.cuff ?? joint.center)
        : joint.center) -
        w / 2) *
        smooth((v - 255) / (joint.y - 255));
    const width = w * scale * (0.86 + 0.12 * smooth((v - 365) / 107));
    for (let i = 0; i <= mesh.cols; i++) {
      const k = (j * (mesh.cols + 1) + i) * 2,
        offset = (i / mesh.cols - center / w) * width * flip;
      mesh.uv[k] = (left + 0.5 + ((w - 1) * i) / mesh.cols) / 2048;
      mesh.uv[k + 1] = 1 - (top + 0.5 + (v * (h - 1)) / h) / 2048;
      point(mesh, k, x + offset * nx, y + offset * ny);
    }
  }
}
export function contourScale(points, y) {
  if (!points?.length) return 1;
  if (y < points[0].y)
    return 1 + (points[0].scale - 1) * smooth(1 + (y - points[0].y) / 155);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    if (y <= b.y) {
      const k = (y - a.y) / (b.y - a.y);
      return a.scale + (b.scale - a.scale) * k;
    }
  }
  return points.at(-1).scale;
}
export function forearmOrder(arm, shell, end, cuff) {
  if (cuff.long || cuff.bottom >= end) return null;
  const row = Math.ceil((Math.max(cuff.bottom, 245) * arm.rows) / end);
  if (row >= arm.rows) return null;
  const start = row * arm.cols * 6;
  const skip = row * (arm.cols + 1);
  const vertices = new Float32Array(
    shell.vertices.length + arm.vertices.length - skip * 2,
  );
  const uv = new Float32Array(vertices.length);
  const indices = new Uint16Array(
    shell.indices.length + arm.indices.length - start,
  );
  vertices.set(shell.vertices);
  vertices.set(arm.vertices.subarray(skip * 2), shell.vertices.length);
  uv.set(shell.uv);
  uv.set(arm.uv.subarray(skip * 2), shell.uv.length);
  indices.set(shell.indices);
  for (let i = start; i < arm.indices.length; i++)
    indices[shell.indices.length + i - start] =
      arm.indices[i] - skip + shell.vertices.length / 2;
  return [
    { ...arm, indices: arm.indices.subarray(0, start) },
    { ...shell, vertices, uv, indices },
  ];
}
function shoulderLayer(torso, parts, cache) {
  const key = parts.map((part) => part.vertices.length).join("/");
  const sources = [...parts, torso];
  let layer = cache.get(key);
  if (!layer) {
    const size = sources.reduce((total, m) => total + m.vertices.length, 0);
    const indices = new Uint16Array(
      sources.reduce((total, m) => total + m.indices.length, 0),
    );
    let cursor = 0,
      index = 0;
    for (const part of sources) {
      for (const n of part.indices) indices[index++] = n + cursor;
      cursor += part.vertices.length / 2;
    }
    layer = {
      texture: torso.texture,
      vertices: new Float32Array(size),
      uv: new Float32Array(size),
      indices,
      bodyOnly: torso,
    };
    cache.set(key, layer);
  }
  let offset = 0;
  for (const part of sources) {
    layer.vertices.set(part.vertices, offset);
    layer.uv.set(part.uv, offset);
    offset += part.vertices.length;
  }
  return layer;
}
export function continuousRig(rig, texture) {
  const { strip, blouse, hem } = rig.wardrobe;
  const torso = surface(texture, blouse, 16, 40);
  const arms = {
    L: surface(texture, strip, 8, 96),
    R: surface(texture, strip, 8, 96),
  };
  const cloth = {},
    shoulders = new Map();
  if (rig.wardrobe.cuff)
    for (const side of ["L", "R"]) {
      cloth["upper" + side] = surface(texture, rig.wardrobe.lining, 8, 96);
      cloth["elbowCap" + side] = surface(texture, rig.wardrobe.shell, 8, 96);
    }
  return (pose, motion, breath = 0, skull) => {
    const angle = pose?.lean ?? 0,
      waist = pose?.waist ?? rig.a.waist;
    const [, , tw, , tx, ty] = rig.sprite.torso,
      [, , sw, sh, , sy] = rig.sprite.skirt;
    const full = sy + sh - ty;
    const collar = rig.a.neck
      ? Math.max(0, Math.min(14, ty - rig.a.neck[1] + 5))
      : 0;
    const socket = (side, arm) => {
      const bind = rig.a["shoulder" + side];
      if (!bind) return arm.shoulder;
      const x = bind[0] - rig.a.waist[0],
        y =
          bind[1] -
          rig.a.waist[1] -
          breath * 3 * (1 - clamp((bind[1] - ty) / full));
      return chestPoint(
        rig.a,
        skull?.chest,
        waist[0] + x * Math.cos(angle) - y * Math.sin(angle),
        waist[1] + x * Math.sin(angle) + y * Math.cos(angle),
      );
    };
    for (let j = 0; j <= torso.rows; j++) {
      const f = j / torso.rows,
        v = ty + f * full,
        free = smooth((v - sy) / sh);
      const width =
        (tw + (sw - tw) * smooth((f - 0.52) / 0.48)) *
        contourScale(rig.wardrobe.contour, v + free * hem.drop);
      const turn = angle + ((pose?.swing ?? angle) - angle) * free;
      for (let i = 0; i <= torso.cols; i++) {
        const x =
          tx +
          tw * 0.5 -
          rig.a.waist[0] +
          (i / torso.cols - 0.5) * width * (1 + free * hem.flare);
        const neckWeight =
          (1 - smooth((v - ty) / 82)) * (1 - smooth(Math.abs(x) / 95));
        const y =
          v -
          rig.a.waist[1] +
          free * hem.drop -
          breath * 3 * (1 - f) -
          collar * neckWeight;
        const k =
          skull && rig.a.neck && rig.a.eyeL
            ? neckInfluence(rig.a, x + rig.a.waist[0], v, rig.a.shoulderL[1])
            : 0;
        const [cx, cy] = chestPoint(rig.a, skull?.chest, x + rig.a.waist[0], v);
        point(
          torso,
          2 * (j * (torso.cols + 1) + i),
          waist[0] +
            x * Math.cos(turn) -
            y * Math.sin(turn) +
            (cx - x - rig.a.waist[0]) * (1 - k) +
            (k ? skull.dx * k : 0),
          waist[1] +
            x * Math.sin(turn) +
            y * Math.cos(turn) +
            (cy - v) * (1 - k) +
            (k ? (skull.dy + 3 * breath) * k : 0),
        );
      }
    }
    const result = { torso, ...cloth },
      roots = [];
    for (const side of ["L", "R"]) {
      const arm = chestArm(
        rig.a,
        skull?.chest,
        pose?.arms.find((a) => a.side === side) ??
          restingArm(rig, side, motion),
      );
      const grip = !!(
        arm.gesture &&
        arm.grip >= 0.5 &&
        rig.gestures?.[arm.gesture]
      );
      bend(arms[side], arm, rig, grip);
      result["fore" + side] = arms[side];
      if (rig.wardrobe.cuff) {
        const lining = cloth["upper" + side],
          shell = cloth["elbowCap" + side];
        const end = grip
          ? rig.wardrobe.wrist.y + (rig.wardrobe.long ? 10 : 4)
          : strip[3];
        for (const [mesh, rect] of [
          [lining, rig.wardrobe.lining],
          [shell, rig.wardrobe.shell],
        ]) {
          for (let j = 0; j <= mesh.rows; j++) {
            const y =
              1 -
              (rect[1] +
                0.5 +
                (((end * j) / mesh.rows) * (rect[3] - 1)) / strip[3]) /
                2048;
            for (let i = 0; i <= mesh.cols; i++)
              mesh.uv[2 * (j * (mesh.cols + 1) + i) + 1] = y;
          }
        }
        const cuff = rig.wardrobe.cuff;
        let drape = arms[side],
          edge = cuff.bottom;
        if (!cuff.long && cuff.line > 245) {
          const upper = Math.atan2(
            arm.elbow[1] - arm.shoulder[1],
            arm.elbow[0] - arm.shoulder[0],
          );
          const fore = Math.atan2(
            arm.wrist[1] - arm.elbow[1],
            arm.wrist[0] - arm.elbow[0],
          );
          const turn = Math.atan2(
            Math.sin(fore - upper),
            Math.cos(fore - upper),
          );
          const fold = smooth((Math.abs(turn) - Math.PI / 4) / (Math.PI / 2));
          if (fold > 0) {
            const angle = fore - turn * fold;
            const reach = Math.hypot(
              arm.wrist[0] - arm.elbow[0],
              arm.wrist[1] - arm.elbow[1],
            );
            bend(
              { ...lining, uv: lining.uv.slice() },
              {
                ...arm,
                wrist: [
                  arm.elbow[0] + Math.cos(angle) * reach,
                  arm.elbow[1] + Math.sin(angle) * reach,
                ],
              },
              rig,
              grip,
            );
            drape = lining;
            edge = 245 + (edge - 245) * (1 - fold);
            const stride = 2 * (lining.cols + 1),
              original = lining.vertices.slice();
            for (let j = 0; j <= lining.rows; j++) {
              const t = (j * end) / lining.rows;
              const y =
                t * (1 - fold) + (t * fold * (245 - cuff.depth)) / cuff.line;
              const row = (y * lining.rows) / end;
              const low = Math.floor(row);
              for (let k = 0; k < stride; k++) {
                const a = original[low * stride + k],
                  b = original[Math.min(lining.rows, low + 1) * stride + k];
                lining.vertices[j * stride + k] = a + (b - a) * (row - low);
              }
            }
          }
        }
        followSleeve(
          drape,
          lining,
          shell,
          96,
          8,
          end,
          rig.wardrobe.cuff,
          Math.atan2(
            arm.elbow[0] - arm.shoulder[0],
            arm.elbow[1] - arm.shoulder[1],
          ),
          {
            point: socket(side, arm),
            sign: side === "L" ? -1 : 1,
            lean: angle,
          },
        );
        const ordered = forearmOrder(arms[side], shell, end, {
          ...cuff,
          bottom: edge,
        });
        if (ordered)
          [result["fore" + side], result["elbowCap" + side]] = ordered;
        const split = Math.round((arms[side].rows * 165) / end);
        const length = (split + 1) * (arms[side].cols + 1) * 2;
        const cut = split * arms[side].cols * 6;
        for (const id of ["upper" + side, "fore" + side, "elbowCap" + side]) {
          const mesh = result[id];
          roots.push({
            vertices: mesh.vertices.subarray(0, length),
            uv: mesh.uv.subarray(0, length),
            indices: mesh.indices.subarray(0, cut),
          });
          result[id] = { ...mesh, indices: mesh.indices.subarray(cut) };
        }
      }
    }
    if (roots.length) result.torso = shoulderLayer(torso, roots, shoulders);
    return result;
  };
}
const cache = new WeakMap();
export function drawConnected(c, rig, tex, pose) {
  if (c.canvas.width === 1 && c.canvas.height === 1) return () => {};
  let state = cache.get(tex);
  if (!state) {
    const canvas =
      c.canvas.ownerDocument?.createElement("canvas") ??
      new c.canvas.constructor(2048, 2048);
    canvas.width = canvas.height = 2048;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(tex, 0, 0);
    state = {
      canvas,
      ctx,
      pixels: ctx.getImageData(0, 0, 2048, 2048).data,
      deform: continuousRig(rig, 0),
    };
    cache.set(tex, state);
  }
  const meshes = state.deform(pose, undefined, pose.breath ?? 0, pose.skull);
  meshes.bodyOnly = meshes.torso.bodyOnly ?? meshes.torso;
  const draw = (...ids) => {
    let l = Infinity,
      t = Infinity,
      r = -Infinity,
      b = -Infinity;
    for (const id of ids) {
      const v = meshes[id].vertices;
      for (let i = 0; i < v.length; i += 2) {
        const x = v[i] * 1024 + 512,
          y = 768 - v[i + 1] * 1024;
        l = Math.min(l, x);
        t = Math.min(t, y);
        r = Math.max(r, x);
        b = Math.max(b, y);
      }
    }
    l = Math.floor(l) - 1;
    t = Math.floor(t) - 1;
    const w = Math.ceil(r) - l + 2,
      h = Math.ceil(b) - t + 2;
    const out = state.ctx.createImageData(w, h);
    for (const id of ids)
      paintMesh(
        out.data,
        w,
        h,
        state.pixels,
        2048,
        2048,
        meshes[id],
        512 - l,
        1480 - t,
        1,
      );
    state.ctx.putImageData(out, 0, 0);
    c.drawImage(state.canvas, 0, 0, w, h, l, t, w, h);
  };
  return (id) => {
    if (!rig.wardrobe.cuff || !id.startsWith("fore")) return draw(id);
    const side = id.at(-1);
    draw("upper" + side, id, "elbowCap" + side);
  };
}
