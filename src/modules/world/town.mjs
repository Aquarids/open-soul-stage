import { planRoute, ObjectStateError } from "./object-motion.mjs";
export function validateTownPlan(town) {
  const point = (p, n = 2) =>
    Array.isArray(p) &&
    p.length === n &&
    p.every((v) => Number.isFinite(v) && Math.abs(v) < 1000);
  const paths = town.walkways ?? [];
  if (
    !Array.isArray(paths) ||
    paths.length > 128 ||
    paths.some(
      (p) =>
        !Array.isArray(p) ||
        p.length < 2 ||
        p.length > 128 ||
        p.some((x) => !point(x)),
    ) ||
    (town.bounds && !point(town.bounds, 4)) ||
    (town.residentialWalk != null && !Number.isFinite(town.residentialWalk))
  )
    throw Error("小镇步道或边界无效");
  const doors = new Set(),
    lots = new Set();
  for (const lot of town.lots) {
    if (
      lots.has(lot.id) ||
      (lot.view && (!point(lot.view, 4) || lot.view[1] <= 0)) ||
      (lot.exits &&
        (!Array.isArray(lot.exits) ||
          lot.exits.length > 12 ||
          !lot.exits.every((e) => point(e.gate, 3) && point(e.link)))) ||
      (lot.doors && (!Array.isArray(lot.doors) || lot.doors.length > 20))
    )
      throw Error("小镇街区出入口无效");
    lots.add(lot.id);
    for (const d of lot.doors ?? []) {
      if (
        !d.id ||
        typeof d.id !== "string" ||
        doors.has(d.id) ||
        !point(d.approach, 3) ||
        !point(d.sign, 3) ||
        typeof d.group !== "string" ||
        !(d.width >= 1 && d.width <= 9) ||
        (d.yaw != null && !Number.isFinite(d.yaw))
      )
        throw Error("室内入口位置或招牌无效");
      doors.add(d.id);
    }
  }
  if (paths.length) {
    const find = streets(paths);
    const [x, z] = paths[0][0];
    for (const [[u, v]] of paths) find([x, 0, z], [u, 0, v]);
  }
}
export function townLayout(
  areas,
  members,
  pack,
  house = areas.find((a) => a.indoor && a.environment?.residence)?.code ??
    areas.find((a) => a.indoor)?.code,
) {
  const residences = house instanceof Set ? house : new Set([house]);
  const lots = pack?.town?.lots ?? [];
  const places = {},
    doors = {};
  const plan = pack?.town;
  let east = Math.max(26, ...lots.map((l) => l.x + 5));
  for (const a of areas
    .filter((g) => !g.indoor)
    .sort((a, b) => a.code.localeCompare(b.code))) {
    const lot = lots.find((l) => l.id === a.code);
    const [left, , , bottom] = a.navigation?.bounds ?? [-5, -4, 5, 4];
    const x = lot?.x ?? east + 3 - left,
      z = lot?.z ?? 0;
    const gate = lot?.gate ?? a.positions.center;
    places[a.code] = {
      x,
      z,
      gate,
      exits: lot?.exits,
      view: lot?.view,
      link: lot?.link ?? [x + gate[0], Math.max(6.5, z + bottom + 1)],
    };
    for (const door of lot?.doors ?? [])
      if (
        areas.some(
          (g) => g.indoor && g.code === door.id && !residences.has(g.code),
        )
      )
        doors[door.id] = { ...door, district: a.code };
    east = Math.max(east, x + (a.navigation?.bounds?.[2] ?? 5));
  }
  const houses = members.map((m, i) => ({
    room: "home:" + m.id,
    name: m.name + "的家",
    x: ((i % 7) - 3) * 7,
    z: 14 + Math.floor(i / 7) * 9,
  }));
  for (const g of areas.filter(
    (g) =>
      g.indoor &&
      !g.environment?.parent &&
      !residences.has(g.code) &&
      !doors[g.code],
  )) {
    const i = houses.length;
    houses.push({
      room: g.code,
      name: g.title,
      x: ((i % 7) - 3) * 7,
      z: 14 + Math.floor(i / 7) * 9,
    });
  }
  const bounds = [
    Math.min(-28, plan?.bounds?.[0] ?? -28),
    Math.min(-8, plan?.bounds?.[1] ?? -8),
    Math.max(east + 3, plan?.bounds?.[2] ?? 0),
    Math.max(20, plan?.bounds?.[3] ?? 20, (houses.at(-1)?.z ?? 14) + 6),
  ];
  return {
    title: pack?.title ?? "小镇",
    places,
    doors,
    walkways: plan?.walkways,
    residentialWalk: plan?.residentialWalk,
    houses,
    bounds,
    version: pack?.version ?? "local",
  };
}
function pathLength(path) {
  let n = 0;
  for (let i = 1; i < path.length; i++)
    n += Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]);
  return n;
}
function streets(paths) {
  const nodes = new Map();
  function node(pair) {
    const key = pair.join(",");
    if (!nodes.has(key))
      nodes.set(key, { point: [pair[0], 0.058, pair[1]], edges: new Map() });
    return nodes.get(key);
  }
  for (const path of paths) {
    let last;
    for (const pair of path) {
      const v = node(pair);
      if (last) {
        const length = pathLength([last.point, v.point]);
        v.edges.set(last, length);
        last.edges.set(v, length);
      }
      last = v;
    }
  }
  const nearest = (point) => {
    let best,
      dist = Infinity;
    for (const v of nodes.values()) {
      const d = pathLength([point, v.point]);
      if (d < dist) {
        best = v;
        dist = d;
      }
    }
    return best;
  };
  return (start, finish) => {
    const a = nearest(start),
      b = nearest(finish);
    if (!a || !b) return [];
    const open = new Set([a]),
      dist = new Map([[a, 0]]),
      prev = new Map();
    while (open.size) {
      let cur;
      for (const n of open) if (!cur || dist.get(n) < dist.get(cur)) cur = n;
      if (cur === b) {
        const result = [];
        for (let node = cur; node; node = prev.get(node))
          result.unshift(node.point);
        return result;
      }
      open.delete(cur);
      for (const [n, weight] of cur.edges) {
        const next = dist.get(cur) + weight;
        if (next < (dist.get(n) ?? Infinity)) {
          dist.set(n, next);
          prev.set(n, cur);
          open.add(n);
        }
      }
    }
    throw new ObjectStateError("两个地点之间没有连通的步道");
  };
}
export function districtTrip(
  a,
  b,
  from,
  to,
  layout,
  now,
  source = a.code,
  target = b.code,
  resolve,
) {
  const endpoint = (room, scene, point) => {
    const door = layout.doors?.[room];
    if (door)
      return {
        lot: layout.places[door.district],
        scene: resolve(door.district),
        point: door.approach,
      };
    const lot =
      layout.places[room] ??
      layout.houses.find(
        (h) => h.room === room.split(":").slice(0, 2).join(":"),
      );
    return { lot, scene, point };
  };
  const A = endpoint(source, a, from),
    B = endpoint(target, b, to);
  if (!A.lot || !B.lot || (A.lot === B.lot && !A.lot.gate)) return;
  const local = ({ scene: g, point, lot }, end) =>
    planRoute(g.navigation, g.objects ?? [], point, end).map(([x, y, z]) => [
      x + lot.x,
      y,
      z + lot.z,
    ]);
  const exits = (side) => {
    const { lot } = side;
    if (lot.gate)
      return [lot, ...(lot.exits ?? [])].map(({ gate, link }) => [
        ...local(side, gate),
        [link[0], 0.058, link[1]],
      ]);
    const door = [lot.x, 0.04, lot.z - 2.7];
    const road = layout.residentialWalk ?? 6.6;
    if (lot.z <= 14) return [[door, [lot.x, 0.05, road]]];
    return [[door, [lot.x + 3.5, 0.04, lot.z - 3], [lot.x + 3.5, 0.05, road]]];
  };
  let path;
  if (A.lot === B.lot) path = local(A, B.point);
  else {
    const between = streets(layout.walkways ?? []);
    const starts = exits(A),
      ends = exits(B);
    let distance = Infinity;
    for (const u of starts)
      for (const v of ends) {
        const candidate = [
          ...u,
          ...between(u.at(-1), v.at(-1)),
          ...v.toReversed(),
        ];
        const length = pathLength(candidate);
        if (length < distance) {
          distance = length;
          path = candidate;
        }
      }
  }
  if (pathLength(path) < 0.001) return;

  const frames = [
    { position: path[0], at: now, yaw: 0, sit: 0, moving: false },
  ];
  for (const p of path.slice(1)) {
    const prev = frames.at(-1),
      dx = p[0] - prev.position[0],
      dz = p[2] - prev.position[2],
      len = Math.hypot(dx, dz);
    if (len < 0.001) continue;
    const yaw = Math.atan2(dx, dz);
    frames.push(
      { ...prev, at: prev.at + 220, yaw, moving: false },
      {
        at: prev.at + 220 + Math.round(560 * len),
        position: p,
        yaw,
        sit: 0,
        moving: true,
      },
    );
  }
  return {
    pose: { position: path.at(-1), yaw: 0 },
    values: {},
    motion: {
      op: "travel",
      frames,
      before: {},
      start: now,
      end: frames.at(-1).at + 1,
    },
  };
}
export function districtSigns(area, doors, areas) {
  const markers = [];
  for (const door of doors) {
    const room = areas.find((g) => g.code === door.id && g.indoor);
    if (room)
      markers.push({
        room: door.id,
        name: room.title,
        at: door.sign,
        group: door.group,
        width: door.width,
        height: 0.75,
        yaw: door.yaw,
      });
  }
  const sign = area.environment?.sign;
  if (sign) markers.push({ ...sign, room: area.code, name: area.title });
  return markers;
}
export function buildTown(layout, areas, pack) {
  const parts = [],
    objects = [],
    markers = [];
  function add(x, y, z, w, h, d, color, group = "town", type = "box", rz = 0) {
    parts.push([type, color, x, y, z, w, h, d, 0, rz, group]);
  }
  const [left, back, right, front] = layout.bounds,
    cx = (left + right) / 2,
    cz = (front + back) / 2;
  add(cx, -0.75, cz, right - left + 4, 1.28, front - back + 4, "627b89");
  add(cx, -0.085, cz, right - left, 0.13, front - back, "88b17d");
  add(cx, -0.01, 6.6, right - left, 0.08, 4.1, "c8b9a0");
  add(cx, 0.032, 6.6, right - left, 0.02, 2.4, "777887");
  for (let x = left + 1; x < right; x += 2)
    add(x, 0.047, 6.6, 0.93, 0.012, 0.065, "ffe7b6");
  for (const part of pack?.parts ?? []) parts.push(part);
  for (const walk of layout.walkways ?? []) {
    for (let i = 1; i < walk.length; i++) {
      const [x, z] = walk[i - 1],
        [u, v] = walk[i];
      parts.push([
        "box",
        "dfc6a2",
        (x + u) / 2,
        0.041,
        (z + v) / 2,
        1.13,
        0.021,
        Math.hypot(u - x, v - z) + 1.12,
        Math.atan2(u - x, v - z),
        0,
        "town",
      ]);
    }
  }
  for (const [id, lot] of Object.entries(layout.places)) {
    const a = areas.find((g) => g.code === id),
      prefix = id + "/";
    const shift = (v) => [v[0] + lot.x, v[1], v[2] + lot.z];
    for (const p of a.parts) {
      if (p[10] === a.environment?.backdrop) continue;
      const q = [...p];
      q[2] += lot.x;
      q[4] += lot.z;
      q[10] = prefix + p[10];
      parts.push(q);
    }
    for (const o of a.objects ?? []) {
      const v = {
        ...o,
        district: id,
        source: o.uid,
        group: prefix + o.group,
        uid: prefix + o.uid,
      };
      if (o.contents) v.contents = prefix + o.contents;
      for (const k of ["seat", "approach", "label", "control", "position"])
        if (o[k]) v[k] = shift(o[k]);
      if (o.bounds)
        v.bounds = o.bounds.map((n, i) => n + (i % 2 ? lot.z : lot.x));
      objects.push(v);
    }
    for (const entry of [lot, ...(lot.exits ?? [])]) {
      const [gx, , gz] = shift(entry.gate),
        [lx, lz] = entry.link;
      add(
        (gx + lx) / 2,
        0.01,
        (gz + lz) / 2,
        Math.abs(gx - lx) + 1.6,
        0.04,
        Math.abs(gz - lz) + 1.6,
        "e8c694",
      );
    }
    const doors = Object.values(layout.doors).filter((d) => d.district === id);
    for (const sign of districtSigns(a, doors, areas)) {
      markers.push({ ...sign, at: shift(sign.at), group: prefix + sign.group });
    }
    if (a.environment?.sign) continue;
    const [left, back, right] = a.navigation?.bounds ?? [-5, -4, 5, 4];
    const width = Math.min(4.6, (right - left) * 0.86);
    const [x, y, z] = shift([(left + right) / 2, 5.62, back - 1.3]);
    const group = prefix + "entrance";
    for (const side of [-1, 1])
      add(x + side * width * 0.38, y / 2, z, 0.14, y, 0.14, "573736", group);
    markers.push({
      room: id,
      name: a.title,
      at: [x, y, z],
      width,
      height: 1.12,
    });
  }
  const colors = ["b35e48", "44727d", "846394", "a4744c", "4c678b"];
  function tree(x, z) {
    add(x, 1, z, 0.25, 1.9, 0.25, "78563f");
    for (const [u, h, r] of [
      [-0.45, 2, 0.99],
      [0.42, 2.25, 1.13],
      [0, 3, 1],
    ])
      add(
        x + u,
        h,
        z,
        r * 1.55,
        r * 1.68,
        r * 1.63,
        h === 3 ? "68a172" : "387e63",
        "town",
        "ball",
      );
  }
  for (let i = 0; i < layout.houses.length; i++) {
    const { room, name, x, z } = layout.houses[i],
      g = "house:" + i,
      c = colors[i % colors.length];
    add(x, 0.026, z - 4, 1.85, 0.06, 4.8, "e9d6b8");
    add(x, 1.57, z, 5, 3.16, 4.5, "ffebc8", g);
    add(x, 3.17, z, 5.64, 0.24, 5.05, c, g);
    for (let j = 0; j < 6; j++)
      add(x, 3.4 + j * 0.22, z, 5.4 - j * 0.78, 0.24, 4.97, c, g);
    for (const sign of [-1, 1]) {
      add(x, 1.12, z + sign * 2.28, 1.14, 2.24, 0.14, "895244", g);
      add(x + 0.35, 1.12, z + sign * 2.39, 0.13, 0.13, 0.12, "f6bf6c", g);
      for (const dx of [-1.61, 1.61]) {
        add(x + dx, 1.7, z + sign * 2.29, 1.26, 1.42, 0.16, c, g);
        add(
          x + dx,
          1.7,
          z + sign * 2.39,
          1.06,
          1.18,
          0.05,
          "ffe39f",
          g,
          "glow",
        );
        add(x + dx, 1.7, z + sign * 2.42, 0.065, 1.18, 0.05, c, g);
        add(x + dx, 1.7, z + sign * 2.42, 1.06, 0.07, 0.05, c, g);
      }
    }
    tree(x + 2.86, z - 2.94);
    for (const side of [-1, 1])
      markers.push({
        room,
        name,
        at: [x, 3.69, z + side * 2.59],
        group: g,
        yaw: side === 1 ? 0 : Math.PI,
        width: 3.72,
        height: 0.85,
      });
  }
  for (let i = layout.houses.length; i < 7; i++) {
    const x = (i - 3) * 7;
    add(x, 0.03, 14, 6.45, 0.08, 8.2, "74a36e");
    add(x, 0.08, 14, 1.22, 0.05, 8.2, "dfc797");
    add(x, 0.08, 14, 6.45, 0.05, 1.2, "dfc797");
    for (const dx of [-2, 2])
      for (const dz of [-2, 2]) {
        if ((dx === dz) === (i % 2 === 0)) tree(x + dx, 14 + dz);
        else {
          add(x + dx, 0.18, 14 + dz, 1.86, 0.35, 1.84, "986349");
          add(x + dx, 0.4, 14 + dz, 1.74, 0.3, 1.75, "417658");
          for (let j = -1; j <= 1; j++)
            for (let k = -1; k <= 1; k++)
              add(
                x + dx + j * 0.54,
                0.69,
                14 + dz + k * 0.54,
                0.46,
                0.43,
                0.46,
                ["ffd579", "fff1b9", "ec8975"][(j + k + 4) % 3],
                "garden",
                "ball",
              );
        }
      }
  }
  for (let x = -25; x < 24; x += 4) tree(x, front - 0.5);
  for (let x = -24; x < 25; x += 8) {
    add(x, 1.35, 8.52, 0.09, 2.7, 0.09, "373c56");
    add(x, 2.81, 8.52, 0.34, 0.57, 0.34, "ffe3aa", "town", "glow");
    add(x, 3.16, 8.52, 0.48, 0.14, 0.48, "373c56", "town", "cone");
  }
  return { parts, objects, markers, layout };
}
