import { legProjection } from "./cloth.mjs";
const angle = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]);
const length = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
function rigid(from, to, turn) {
  const c = Math.cos(turn),
    s = Math.sin(turn);
  return (x, y) => [
    to[0] + (x - from[0]) * c - (y - from[1]) * s,
    to[1] + (x - from[0]) * s + (y - from[1]) * c,
  ];
}
function bone(a, b, p, q) {
  const t = angle(a, b),
    r = angle(p, q),
    k = length(p, q) / length(a, b),
    u = Math.cos(t),
    v = Math.sin(t),
    c = Math.cos(r),
    s = Math.sin(r);
  return (x, y) => {
    const dx = x - a[0],
      dy = y - a[1],
      along = (dx * u + dy * v) * k,
      across = dy * u - dx * v;
    return [p[0] + along * c - across * s, p[1] + along * s + across * c];
  };
}
export function actionTransforms(a, pose, rig) {
  const head = rigid(a.neck, pose.neck, pose.headAngle),
    body = rigid(a.waist, pose.waist, pose.lean);
  const map = {
    head,
    neck: body,
    torso: body,
    accessory: body,
    hairBack: rigid(
      a.neck,
      pose.neck,
      pose.lean * 0.65 + pose.headAngle * 0.35,
    ),
    skirt: rigid(a.waist, pose.waist, pose.swing),
    tail: rigid(a.waist, pose.waist, pose.swing * 0.48),
  };
  if (pose.faceTurn) {
    const span = a.eyeR[0] - a.eyeL[0];
    map.head = (x, y) => head(x + pose.faceTurn * span * 0.105, y);
  }
  for (const { side: s, shoulder, elbow, wrist, hand } of pose.arms) {
    const sh = a["shoulder" + s],
      el = a["elbow" + s],
      wr = a["wrist" + s];
    map["shoulderCap" + s] = rigid(sh, shoulder, pose.lean);
    map["upper" + s] = bone(sh, el, shoulder, elbow);
    map["elbowCap" + s] = rigid(el, elbow, 0);
    map["fore" + s] = bone(el, wr, elbow, wrist);
    map["hand" + s] = rigid(wr, wrist, hand);
  }
  for (const { side: s, hip, knee, ankle, toe } of pose.legs) {
    const h = a["hip" + s],
      k = a["knee" + s],
      an = a["ankle" + s];
    map["hipCap" + s] = rigid(h, hip, angle(hip, knee) - angle(h, k));
    map["thigh" + s] = bone(h, k, hip, knee);
    map["joint" + s] = rigid(k, knee, 0);
    map["calf" + s] = bone(k, an, knee, ankle);
    if (rig?.wardrobe?.continuousLegs) {
      const project = legProjection(h, k, an, hip, knee, ankle);
      if (project)
        map["thigh" + s] = map["joint" + s] = map["calf" + s] = project;
    }
    const shoe = rigid(an, ankle, toe);
    map["shoe" + s] = pose.hips
      ? (x, y) => shoe(x + Math.max(0, y - an[1]) * 0.175 * pose.hips, y)
      : shoe;
  }
  return map;
}
function quad(index, rect, size, project) {
  const [x, y, w, h] = rect,
    [width, height] = size;
  const uv = [],
    vertices = [];
  for (const [i, j] of [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]) {
    const [u, v] = project(i * w, j * h);
    vertices.push((u - 512) / 1024, (768 - v) / 1024);
    uv.push((x + i * w) / width, 1 - (y + j * h) / height);
  }
  return {
    texture: index,
    uv: new Float32Array(uv),
    vertices: new Float32Array(vertices),
  };
}
function clothGrid(texture, rect, rows, cols) {
  const [sx, sy, w, h, l, t] = rect,
    vertices = [],
    uv = [],
    indices = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const x = (w * i) / cols,
        y = (h * j) / rows;
      vertices.push((l + x - 512) / 1024, (768 - t - y) / 1024);
      uv.push((sx + x) / 2048, 1 - (sy + y) / 2048);
      const p = j * (cols + 1) + i;
      if (j < rows && i < cols)
        indices.push(p, p + 1, p + cols + 2, p, p + cols + 2, p + cols + 1);
    }
  return {
    texture,
    vertices: new Float32Array(vertices),
    uv: new Float32Array(uv),
    indices: new Uint16Array(indices),
  };
}
export function fittedLayers(rig, assets) {
  const layers = {};
  for (const id of assets?.adjusted ?? []) {
    const rect = rig.sprite[id];
    if (id === "skirt" && rig.wardrobe?.hem) {
      layers[id] = clothGrid(assets.atlas, rect, 12, 12);
      continue;
    }
    if (rig.wardrobe?.continuousLegs && /^(thigh|calf|joint)[LR]$/.test(id)) {
      const cut = rig.a["knee" + id.at(-1)][1],
        r = [...rect];
      if (id.startsWith("thigh")) r[3] = cut - r[5];
      if (id.startsWith("calf")) {
        r[1] += cut - r[5];
        r[3] -= cut - r[5];
        r[5] = cut;
      }
      if (id.startsWith("joint")) r[3] = 0;
      layers[id] = clothGrid(
        assets.atlas,
        r,
        Math.max(1, Math.ceil(r[3] / 7)),
        1,
      );
      continue;
    }
    layers[id] = quad(assets.atlas, rect, [2048, 2048], (x, y) => [
      rect[4] + x,
      rect[5] + y,
    ]);
  }
  return layers;
}
export function mouthMesh(rig, assets, expression, opening) {
  if (!rig?.lips || assets?.atlas == null || !rig.sprite?.mouth) return;
  const amount = Math.max(0, Math.min(1, opening ?? 0));
  const frown = (expression?.frown ?? 0) > 0.4 && amount <= 0.07;
  const key =
    amount > 0.07
      ? "mouthOpen"
      : expression?.hush > 0.4
        ? "mouthHush"
        : frown || expression?.smile > 0.32
          ? "mouthSmile"
          : "mouth";
  const sprite = rig.sprite[key] ?? rig.sprite.mouth;
  const [, , , h, x, y] = sprite;
  const height = key === "mouthOpen" ? 0.32 + 0.68 * amount : 1;
  return quad(assets.atlas, sprite, [2048, 2048], (u, v) => [
    x + u,
    y + h / 2 + (v - h / 2) * height * (frown ? -1 : 1),
  ]);
}
export function lashMesh(rig, assets, side) {
  const sprite = rig.sprite["lid" + side];
  if (!sprite || assets?.atlas == null) return;
  return quad(assets.atlas, sprite, [2048, 2048], (u, v) => [
    sprite[4] + u,
    sprite[5] + v,
  ]);
}
export function swaps(rig, pose, assets) {
  const map = {};
  if (!assets || !pose) return map;
  for (const arm of pose.arms) {
    const { side, gesture: id, elbow, wrist } = arm;
    const anchors = rig.gestures?.[id],
      sprite = rig.sprite[id],
      cuff = assets[side];
    if (!id || arm.grip < 0.5 || !anchors || !sprite || !cuff) continue;
    const sign = side === "L" ? -1 : 1,
      stretch = sign * Math.max(0.5, Math.min(4, anchors.stretch || 1));
    const dx = (anchors.tip[0] - anchors.wrist[0]) * stretch,
      dy = anchors.tip[1] - anchors.wrist[1];
    const scale = arm.handLength / Math.max(1, Math.hypot(dx, dy));
    const theta = arm.palmAngle - Math.atan2(dy, dx);
    const rot = rigid([0, 0], wrist, theta);
    const project = (x, y) =>
      rot(
        (x - anchors.wrist[0]) * stretch * scale,
        (y - anchors.wrist[1]) * scale,
      );
    arm.tip = project(...anchors.tip);
    if (anchors.palm) arm.palm = project(...anchors.palm);
    map["hand" + side] = quad(assets.atlas, sprite, [2048, 2048], project);
    const { width, height, x, y, baseX, baseY } = cuff;
    map["fore" + side] = quad(
      cuff.texture,
      [0, 0, width, height],
      [width, height],
      bone([x, y], [baseX, baseY], wrist, elbow),
    );
  }
  return map;
}
const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
export function installAttachments(core, names) {
  let current = {};
  const restore = [];
  for (const [method, key] of Object.entries({
    getDrawableTextureIndex: "texture",
    getDrawableVertexIndexCount: 6,
    getDrawableVertexCount: 4,
    getDrawableVertexIndices: indices,
    getDrawableVertexUvs: "uv",
    getDrawableCulling: false,
  })) {
    const original = core[method];
    if (!original) continue;
    core[method] = function (index) {
      const item = current[names.get(index)];
      if (item?.indices) {
        if (method === "getDrawableVertexIndexCount")
          return item.indices.length;
        if (method === "getDrawableVertexCount")
          return item.vertices.length / 2;
        if (method === "getDrawableVertexIndices") return item.indices;
      }
      return item
        ? typeof key === "string"
          ? item[key]
          : key
        : original.call(this, index);
    };
    restore.push(() => {
      core[method] = original;
    });
  }
  return {
    set(value) {
      current = value;
    },
    vertices(index) {
      return current[names.get(index)]?.vertices;
    },
    dispose() {
      for (const f of restore) f();
    },
  };
}
