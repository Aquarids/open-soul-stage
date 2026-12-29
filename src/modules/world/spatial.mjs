const range = (x, a, b) => Number.isFinite(x) && x >= a && x <= b;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const check = (v, msg) => {
  if (!v) throw Error(msg);
};
export function camera(spec) {
  const { eyeM, horizon, vanish, fov, tilt = 0, aspect = 1.5 } = spec;
  check(
    range(eyeM, 0.45, 6) &&
      range(horizon, -0.35, 0.75) &&
      range(vanish, -0.6, 1.6) &&
      range(fov, 18, 109) &&
      range(tilt, -0.35, 0.35) &&
      range(aspect, 0.35, 4),
    "相机参数越界",
  );
  const f = 0.5 / Math.tan((fov * Math.PI) / 360),
    pitch = Math.atan((0.5 - horizon) / f);
  return {
    eyeM,
    horizon,
    vanish,
    fov,
    tilt,
    aspect,
    f,
    c: Math.cos(pitch),
    s: Math.sin(pitch),
  };
}
export function project(cam, X, Z, Y = 0) {
  const dy = Y - cam.eyeM,
    z = Z * cam.c - dy * cam.s;
  check(z > 0.01, "投影在相机后方");
  const x = cam.vanish + (cam.f * X) / z / cam.aspect;
  return [
    x,
    0.5 - (cam.f * (dy * cam.c + Z * cam.s)) / z + cam.tilt * (x - cam.vanish),
  ];
}
export function unproject(cam, x, y, Y = 0) {
  const v = 0.5 - y + cam.tilt * (x - cam.vanish),
    den = cam.f * cam.s - v * cam.c;
  check(den > 0.005, "落点超出地平线");
  const Z = ((cam.eyeM - Y) * (cam.f * cam.c + v * cam.s)) / den;
  check(Z > 0.05 && Z < 1000, "深度越界");
  return [
    ((x - cam.vanish) * cam.aspect * (Z * cam.c + (cam.eyeM - Y) * cam.s)) /
      cam.f,
    Z,
  ];
}
export function projectedHeight(cam, X, Z, meters, elevation = 0) {
  return (
    project(cam, X, Z, elevation)[1] - project(cam, X, Z, elevation + meters)[1]
  );
}
export function heightAt(cam, x, y, meters) {
  const [X, Z] = unproject(cam, x, y);
  return projectedHeight(cam, X, Z, meters);
}
export function metersAt(cam, x, y, height) {
  const [X, Z] = unproject(cam, x, y),
    v = 0.5 - y + height;
  return (
    cam.eyeM +
    (Z * (v * cam.c - cam.f * cam.s) + (cam.tilt * cam.f * X) / cam.aspect) /
      (cam.f * cam.c + v * cam.s)
  );
}
export function edgeAt(edge, x) {
  const k = clamp(x, 0, 1) * (edge.length - 1),
    i = Math.min(edge.length - 2, Math.floor(k));
  return mix(edge[i], edge[i + 1], k - i);
}
export function metricGrid(plane) {
  const { camera: c, edge } = plane;
  const near = unproject(c, 0.5, 1)[1],
    far = Math.min(
      near + 30,
      unproject(c, 0.5, Math.max(c.horizon + 0.03, Math.min(...edge)))[1],
    );
  const step = far - near > 9 ? 1 : 0.5,
    lines = [];
  function line(points) {
    let run = [];
    for (const [x, y] of points) {
      if (x >= 0 && x <= 1 && y >= edgeAt(edge, x) && y <= 1) run.push([x, y]);
      else {
        if (run.length > 1) lines.push(run);
        run = [];
      }
    }
    if (run.length > 1) lines.push(run);
  }
  const width = Math.min(40, ((far * c.aspect) / c.f) * 1.2);
  for (let X = -Math.ceil(width / step) * step; X <= width; X += step)
    line(
      Array.from({ length: 101 }, (_, i) =>
        project(c, X, mix(near * 0.7, far * 1.3, i / 100)),
      ),
    );
  for (let Z = Math.ceil((near * 0.7) / step) * step; Z < far * 1.3; Z += step)
    line(
      Array.from({ length: 141 }, (_, i) =>
        project(c, width * (i / 70 - 1), Z),
      ),
    );
  return lines;
}
export function placeObject(o, c, spec) {
  const { foot, heightM, widthM, depthM, contact = 1 } = spec;
  check(
    Array.isArray(foot) &&
      range(foot[0], 0, 1) &&
      range(foot[1], 0, 1) &&
      range(heightM, 0.03, 12) &&
      range(widthM, 0.02, 15) &&
      range(depthM, 0.01, 12) &&
      range(contact, 0.55, 1),
    "物件缺少有效接地点或尺寸",
  );
  const [x, y] = foot,
    [X, Z] = unproject(c, x, y);
  const height = projectedHeight(c, X, Z, heightM) / contact;
  check(range(height, 0.006, 1.3), "投影尺寸无效");
  return {
    ...o,
    x,
    y: y + height * (1 - contact),
    height,
    contactY: y,
    support: "floor",
    metric: { X, Z, heightM, widthM, depthM, contact },
  };
}
export function footprint(o) {
  const { X, Z, widthM: w, depthM: d } = o.metric;
  return [
    [X - w / 2, Z],
    [X + w / 2, Z],
    [X + w / 2, Z + d],
    [X - w / 2, Z + d],
  ];
}
export function validFoot(c, edge, objects, x, y) {
  if (!range(x, 0.035, 0.965) || !range(y, edgeAt(edge, x) + 0.008, 0.979))
    return false;
  let world;
  try {
    world = unproject(c, x, y);
  } catch {
    return false;
  }
  const [X, Z] = world;
  return objects.every((o) => {
    if (!o.metric) return true;
    const m = o.metric,
      dx = Math.max(0, Math.abs(X - m.X) - m.widthM / 2),
      dz = Math.max(0, m.Z - Z, Z - m.Z - m.depthM);
    return dx * dx + dz * dz >= 0.145 ** 2;
  });
}
export function planPath(c, edge, objects, start, end) {
  const free = (x, y) => validFoot(c, edge, objects, x, y);
  const visible = (a, b) => {
    const n = Math.max(
      2,
      Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) * 240),
    );
    for (let i = 0; i <= n; i++)
      if (!free(mix(a[0], b[0], i / n), mix(a[1], b[1], i / n))) return false;
    return true;
  };
  check(free(...start), "起点碰撞或位于地面外");
  check(free(...end), "目标碰撞或位于地面外");
  if (visible(start, end)) return [start, end];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const goal = unproject(c, ...end);
  const queue = [{ p: start, w: unproject(c, ...start), cost: 0, f: 0 }],
    seen = new Map();
  for (let count = 0; queue.length && count < 7000; count++) {
    queue.sort((a, b) => b.f - a.f);
    const v = queue.pop();
    if (visible(v.p, end)) {
      const path = [end];
      for (let cur = v; cur; cur = cur.prev) path.unshift(cur.p);
      const result = [start];
      for (let i = 0; i < path.length - 1;) {
        let j = path.length - 1;
        while (j > i + 1 && !visible(path[i], path[j])) j--;
        result.push(path[j]);
        i = j;
      }
      return result;
    }
    for (const dx of [-1, 0, 1])
      for (const dy of [-1, 0, 1]) {
        if (!dx && !dy) continue;
        const p = [v.p[0] + dx / 80, v.p[1] + dy / 100],
          key = Math.round(p[0] * 80) + "," + Math.round(p[1] * 100);
        if (!visible(v.p, p)) continue;
        const w = unproject(c, ...p),
          cost = v.cost + dist(w, v.w);
        if ((seen.get(key) ?? Infinity) <= cost + 1e-6) continue;
        seen.set(key, cost);
        queue.push({ p, w, cost, f: cost + dist(w, goal), prev: v });
      }
  }
  throw Error("没有连通的通道");
}
export function samplePath(space, t) {
  const { camera: c, actorM, path } = space;
  const points = path.map((p) => unproject(c, ...p));
  const lengths = points
    .slice(1)
    .map(([x, z], i) => Math.hypot(x - points[i][0], z - points[i][1]));
  let distance = lengths.reduce((a, b) => a + b, 0) * clamp(t, 0, 1);
  for (let i = 0; i < lengths.length; i++) {
    if (distance > lengths[i] && i < lengths.length - 1) {
      distance -= lengths[i];
      continue;
    }
    const k = distance / (lengths[i] || 1),
      X = mix(points[i][0], points[i + 1][0], k),
      Z = mix(points[i][1], points[i + 1][1], k);
    const [x, y] = project(c, X, Z);
    return { x, y, X, Z, height: projectedHeight(c, X, Z, actorM) };
  }
  throw Error("路径为空");
}
export function planSpace(place, raw) {
  const c = camera(raw?.camera ?? {}),
    edge = raw?.edge;
  check(
    Array.isArray(edge) &&
      edge.length === 5 &&
      edge.every((v, i) =>
        range(v, c.horizon + c.tilt * (i / 4 - c.vanish) + 0.025, 1),
      ),
    "地面边界必须为五个有效点并且低于地平线",
  );
  const actorM = place.actorM ?? raw.actorM;
  check(range(actorM, 0.6, 2.7), "缺少角色的身高标尺");
  check(
    typeof raw.reference === "string" && raw.reference.length > 1,
    "缺少场景尺度参照",
  );
  const points = place.objects ?? [];
  const objects = points.map((o, i) => {
    if (o.support !== "floor" && o.mount !== "floor") return o;
    if (o.support && o.support !== "floor") return o;
    const spec = raw.items?.find((s) => s?.index === i);
    check(spec, "缺少第" + i + "号物体落点与比例");
    const obj = placeObject(o, c, spec);
    delete obj.estimated;
    check(obj.contactY >= edgeAt(edge, obj.x), "物件 " + i + " 位于地面外");
    check(
      obj.y - obj.height >= -0.06 && obj.y <= 1.065,
      "物件 " + i + " 比例或落点超出画面",
    );
    return obj;
  });
  for (const [i, o] of objects.entries()) {
    if (!o.metric) continue;
    const m = o.metric;
    const back = project(c, m.X, m.Z + m.depthM);
    check(
      back[1] + 0.035 >= edgeAt(edge, back[0]),
      "物件 " + i + " 后边穿过墙面",
    );
    for (const b of objects.slice(0, i)) {
      if (!b.metric) continue;
      const n = b.metric;
      const overlapX = (m.widthM + n.widthM) / 2 - Math.abs(n.X - m.X);
      const overlapZ =
        Math.min(n.Z + n.depthM, m.Z + m.depthM) - Math.max(n.Z, m.Z);
      check(
        Math.min(overlapX, overlapZ) < 0.035,
        "物件 " + i + " 的占地与前一件相交",
      );
    }
  }
  bindRoad(objects, place.road, c, true);
  const start = raw.start,
    end = raw.target;
  for (const p of [start, end])
    check(
      Array.isArray(p) && p.length === 2 && p.every((v) => range(v, 0, 1)),
      "起点或目标点缺失",
    );
  const path = planPath(c, edge, objects, start, end);
  const spatial = {
    camera: c,
    actorM,
    path,
    reference: raw.reference.slice(0, 150),
    surface: "floor",
    version: 1,
  };
  const actor = samplePath(spatial, 0),
    goal = samplePath(spatial, 1);
  check(
    actor.height > 0.2 &&
      actor.height < 0.96 &&
      goal.height > 0.12 &&
      goal.height < 0.96,
    "人物投影占高异常",
  );
  check(
    actor.y - actor.height >= 0.012 && goal.y - goal.height >= 0.012,
    "角色头部超出画面",
  );
  if (place.windows?.length) {
    const window = raw.targetWindow;
    if (window != null) {
      check(
        Array.isArray(window) &&
          window.length === 4 &&
          window.every((v) => range(v, 0, 1)) &&
          window[2] - window[0] > 0.025 &&
          window[3] > window[1] &&
          window[3] < end[1],
        "目标窗户框必须在脚底上方",
      );
      spatial.targetWindow = window;
    }
    check(
      (window ? [window] : place.windows).some(
        ([l, , r]) => end[0] >= l - 0.045 && end[0] <= r + 0.045,
      ),
      "终点未对准窗户",
    );
    check(
      goal.Z > actor.Z + 0.18 && goal.height < actor.height,
      "窗边没有合理纵深",
    );
  }
  const ground = { edge, vanish: c.vanish, camera: c };
  return {
    ...place,
    spatial,
    ground,
    objects,
    floor: actor.y,
    height: actor.height,
  };
}
export function moveMetric(o, plane, x, y, height) {
  const c = plane.camera,
    m = o.metric;
  if (!c || !m) return { ...o, x, y, height: height ?? o.height };
  const contactY = clamp(
    y - (height ?? o.height) * (1 - m.contact),
    edgeAt(plane.edge, x) + 0.01,
    0.99,
  );
  const factor = height
    ? metersAt(c, x, contactY, height * m.contact) / m.heightM
    : 1;
  return placeObject(o, c, {
    foot: [x, contactY],
    widthM: m.widthM * factor,
    heightM: m.heightM * factor,
    depthM: m.depthM * factor,
    contact: m.contact,
  });
}

export function refreshLayout(place, objects) {
  if (!place.spatial) return { objects };
  const { camera: c, path } = place.spatial;
  const mapped = objects.map((o) => {
    if (o.metric || o.support !== "floor") return o;
    const h = metersAt(c, o.x, o.contactY, o.height);
    const [l, t, r, b] = o.src ?? [0, 0, 1, 1];
    const width = clamp((h * c.aspect * (r - l)) / (b - t), 0.05, 12);
    return placeObject({ ...o, estimated: true }, c, {
      foot: [o.x, o.contactY],
      heightM: h,
      widthM: width,
      depthM: Math.min(width, h) * 0.5,
    });
  });
  return {
    objects: bindRoad(mapped, place.road, c, true),
    ground: place.ground,
    floor: place.floor,
    height: place.height,
    spatial: {
      ...place.spatial,
      path: planPath(c, place.ground.edge, mapped, path[0], path.at(-1)),
    },
  };
}

export function bindRoad(objects, road, camera, strict = false) {
  if (!road) return objects;
  const rows = objects
    .filter((o) => o.support === "floor")
    .map((o) => {
      const y = o.contactY ?? o.y;
      let top = y - Math.min(0.1, o.height * 0.28);
      if (camera && o.metric) {
        const m = o.metric;
        top = project(camera, m.X, m.Z + m.depthM)[1];
      }
      return { o, y, top };
    })
    .sort((a, b) => a.top - b.top);
  const groups = [];
  for (const p of rows) {
    const g = groups.at(-1);
    if (!g || p.top > g.end + 0.016) groups.push({ list: [p], end: p.y });
    else {
      g.list.push(p);
      g.end = Math.max(g.end, p.y);
    }
  }
  for (const { list, end } of groups) {
    const rate = 0.48 + 0.93 * clamp((end - road) / (1 - road), 0, 1);
    for (const { o } of list) o.rate = rate;
    if (!strict || !camera) continue;
    for (const [i, a] of list.entries())
      for (const b of list.slice(0, i)) {
        if (
          !a.o.metric ||
          !b.o.metric ||
          a.top > b.y + 0.016 ||
          b.top > a.y + 0.016
        )
          continue;
        const half = (o) => {
          const m = o.metric;
          return Math.abs(project(camera, m.X + m.widthM / 2, m.Z)[0] - o.x);
        };
        const dx = Math.abs(a.o.x - b.o.x);
        check(
          Math.min(dx, 1 - dx) > half(a.o) + half(b.o) + 0.009,
          a.o.name +
            "与" +
            b.o.name +
            "在循环步道上相撞，请拉开横向距离，含画面左右拼接处。",
        );
      }
  }
  return objects;
}

export function mountedSize(o, place) {
  if (!place.spatial || o.support === "floor") return;
  const { camera: c } = place.spatial;
  const parent = place.objects.find((p) => p.uid === o.support && p.metric);
  const floor = parent?.contactY ?? edgeAt(place.ground.edge, o.x);
  const [X, Z] = unproject(c, o.x, floor);
  const elevationM = metersAt(c, o.x, floor, floor - o.y);
  const top = metersAt(c, o.x, floor, floor - o.y + o.height);
  return { X, Z, elevationM, heightM: top - elevationM, estimated: true };
}
