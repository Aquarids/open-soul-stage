import { planRoute } from "./object-motion.mjs";
export function townLayout(
  areas,
  members,
  pack,
  house = areas.find((a) => a.indoor && a.environment?.residence)?.code ??
    areas.find((a) => a.indoor)?.code,
) {
  const residences = house instanceof Set ? house : new Set([house]);
  const lots = pack?.town?.lots ?? [];
  const places = {};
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
      link: lot?.link ?? [x + gate[0], Math.max(6.5, z + bottom + 1)],
    };
    east = Math.max(east, x + (a.navigation?.bounds?.[2] ?? 5));
  }
  const houses = members.map((m, i) => ({
    room: "home:" + m.id,
    name: m.name + "的家",
    x: ((i % 7) - 3) * 7,
    z: 14 + Math.floor(i / 7) * 9,
  }));
  for (const g of areas.filter(
    (g) => g.indoor && !g.environment?.parent && !residences.has(g.code),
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
    -28,
    -8,
    east + 3,
    Math.max(20, (houses.at(-1)?.z ?? 14) + 6),
  ];
  return {
    title: pack?.title ?? "小镇",
    places,
    houses,
    bounds,
    version: pack?.version ?? "local",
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
) {
  const house = (room) =>
    layout.houses?.find(
      (h) => h.room === room.split(":").slice(0, 2).join(":"),
    );
  const A = layout.places[source] ?? house(source),
    B = layout.places[target] ?? house(target);
  if (!A || !B || A === B) return;
  const local = (g, u, v, lot) =>
    planRoute(g.navigation, g.objects ?? [], u, v).map(([x, y, z]) => [
      x + lot.x,
      y,
      z + lot.z,
    ]);
  const outside = (g, point, lot) => {
    if (lot.gate)
      return [
        ...local(g, point, lot.gate, lot),
        [lot.link[0], 0.04, lot.link[1]],
      ];
    const door = [lot.x, 0.04, lot.z - 2.7];
    if (lot.z <= 14) return [door, [lot.x, 0.04, 6.6]];
    return [door, [lot.x + 3.5, 0.04, lot.z - 3], [lot.x + 3.5, 0.04, 6.6]];
  };
  const path = [...outside(a, from, A), ...outside(b, to, B).reverse()];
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
  for (const [id, lot] of Object.entries(layout.places)) {
    const a = areas.find((g) => g.code === id),
      prefix = id + "/";
    const shift = (v) => [v[0] + lot.x, v[1], v[2] + lot.z];
    for (const p of a.parts) {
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
    const [gx, , gz] = shift(lot.gate),
      [lx, lz] = lot.link;
    add(
      (gx + lx) / 2,
      0.01,
      (gz + lz) / 2,
      Math.abs(gx - lx) + 1.6,
      0.04,
      Math.abs(gz - lz) + 1.6,
      "e8c694",
    );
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
