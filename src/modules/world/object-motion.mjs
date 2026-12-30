export class ObjectStateError extends Error {
  code = "object_state";
}
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const distance = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
const angle = (a, b, u) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u;
const directions = {
  front: 0,
  left: -Math.PI / 2,
  right: Math.PI / 2,
  back: Math.PI,
};
export function floorAt(nav, x, z) {
  return (
    nav?.surfaces?.find(
      ([l, t, r, b]) => x >= l && x <= r && z >= t && z <= b,
    )?.[4] ?? 0
  );
}
export function clearPath(a, b, blocks) {
  return blocks.every((box) => {
    let start = 0,
      end = 1;
    for (const [i, j] of [
      [0, 0],
      [2, 1],
    ]) {
      const d = b[i] - a[i];
      if (Math.abs(d) < 1e-7) {
        if (a[i] <= box[j] || a[i] >= box[j + 2]) return true;
        continue;
      }
      const u = (box[j] - a[i]) / d,
        v = (box[j + 2] - a[i]) / d;
      start = Math.max(start, Math.min(u, v));
      end = Math.min(end, Math.max(u, v));
    }
    return end <= start + 1e-7;
  });
}
export function planRoute(nav, objects, from, to) {
  const radius = nav?.radius ?? 0.28;
  const bounds = nav?.bounds ?? [-100, -100, 100, 100];
  const blocks = [
    ...(nav?.obstacles ?? []),
    ...objects.filter((o) => o.bounds).map((o) => o.bounds),
  ].map((b) => b.map((v, i) => v + (i < 2 ? -radius : radius)));
  const safe = (v) =>
    v[0] >= bounds[0] &&
    v[2] >= bounds[1] &&
    v[0] <= bounds[2] &&
    v[2] <= bounds[3] &&
    clearPath(v, v, blocks);
  if (!safe(from) || !safe(to))
    throw new ObjectStateError("站位被占用或超出可达范围");
  const vertices = [from, to];
  for (const [l, t, r, b] of blocks)
    for (const x of [l - 0.015, r + 0.015])
      for (const z of [t - 0.015, b + 0.015]) {
        const p = [x, floorAt(nav, x, z), z];
        if (safe(p)) vertices.push(p);
      }
  const costs = vertices.map(() => Infinity),
    prev = [],
    done = new Set();
  costs[0] = 0;
  while (true) {
    let i = -1;
    for (let k = 0; k < vertices.length; k++)
      if (!done.has(k) && costs[k] < (i < 0 ? Infinity : costs[i])) i = k;
    if (i < 0) throw new ObjectStateError("家具之间没有可通行路线");
    if (i === 1) break;
    done.add(i);
    for (let j = 0; j < vertices.length; j++) {
      if (done.has(j)) continue;
      const cost = costs[i] + distance(vertices[i], vertices[j]);
      if (cost < costs[j] && clearPath(vertices[i], vertices[j], blocks)) {
        prev[j] = i;
        costs[j] = cost;
      }
    }
  }
  const path = [];
  for (let i = 1; i != null; i = prev[i]) path.unshift(vertices[i]);
  return path;
}
export function planObject(scene, state, cmd, now) {
  if (state.motion?.end > now) throw new ObjectStateError("请等当前动作完成");
  const objects = scene.objects ?? [],
    op = cmd.op;
  const target = objects.find((o) => o.uid === cmd.uid || o.name === cmd.uid);
  const start = state.pose ?? { position: scene.positions.center, yaw: 0 };
  const seat = objects.find((o) => o.uid === start.seated);
  const before = state.values ?? {};
  const values = structuredClone(before);
  const get = (id) => (values[id] ??= {});
  const held = objects.find((o) => values[o.uid]?.held);
  const walk = op === "walk",
    turn = op === "face";
  if (!walk && !turn && !target?.actions.includes(op))
    throw new ObjectStateError("物件没有这个交互点");
  if (turn && seat) throw new ObjectStateError("请先起身");
  if (op === "stand" && seat !== target)
    throw new ObjectStateError("没有坐在这个座位上");
  if (op === "sit" && (seat === target || get(target.uid).occupied))
    throw new ObjectStateError("座位已被占用");
  if (op === "pick_up" && held) throw new ObjectStateError("手里已有物件");
  if (op === "drink" && (get(target.uid).amount ?? target.amount) <= 0)
    throw new ObjectStateError("已经喝完了");
  if (op === "drink" && held && held !== target)
    throw new ObjectStateError("请先放下手里的物件");
  if (op === "put_down" && held !== target)
    throw new ObjectStateError("手里没有这件物品");
  if (op === "toggle" && held) throw new ObjectStateError("请先放下手里的物件");
  const stay = turn || (op === "drink" && held === target);
  const source = seat && !stay ? seat.approach : start.position;
  const goal = stay
    ? source
    : walk
      ? scene.positions[cmd.target]
      : target.approach;
  if (!goal) throw new ObjectStateError("没有可用的交互站位");
  const path = stay
    ? [source]
    : planRoute(scene.navigation, objects, source, goal);
  const yaw =
    walk || turn
      ? (directions[cmd.facing] ?? 0)
      : stay
        ? start.yaw
        : (target.yaw ?? 0);
  const pose = {
    position: op === "sit" ? target.seat : goal,
    yaw,
    seated: op === "sit" ? target.uid : stay ? start.seated : undefined,
  };
  if (seat && !stay) get(seat.uid).occupied = false;
  if (op === "sit") get(target.uid).occupied = true;
  if (op === "toggle")
    get(target.uid).on =
      typeof cmd.on === "boolean" ? cmd.on : !(get(target.uid).on ?? target.on);
  if (op === "drink")
    get(target.uid).amount = Math.max(
      0,
      (get(target.uid).amount ?? target.amount) - target.serving,
    );
  if (op === "pick_up" || op === "drink") get(target.uid).held = true;
  if (op === "put_down") get(target.uid).held = false;
  let time = now;
  const frames = [];
  const step = (ms, position, yaw, sit = 0, moving = false) => {
    time += ms;
    frames.push({ at: time, position, yaw, sit, moving });
  };
  step(0, start.position, start.yaw, seat ? 1 : 0);
  if (seat && !stay) step(670, source, start.yaw);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      d = distance(a, b);
    if (d < 0.001) continue;
    const heading = Math.atan2(b[0] - a[0], b[2] - a[2]);
    step(240, a, heading);
    step(Math.round(d * 790), b, heading, 0, true);
  }
  step(320, goal, yaw, stay && seat ? 1 : 0);
  const contact = time,
    acquire = op === "pick_up" || (op === "drink" && !held);
  const sip = contact + (acquire ? 1050 : 0);
  if (op === "sit") step(720, target.seat, yaw, 1);
  if (acquire) time += 1050;
  if (op === "drink") time += 1840;
  if (op === "toggle" || op === "put_down") time += 1100;
  const end = time + 80;
  return {
    pose,
    values,
    motion: {
      op,
      uid: target?.uid,
      start: now,
      end,
      frames,
      contact,
      sip,
      acquire,
      before,
    },
  };
}
export function facingAt(yaw) {
  return Math.abs(Math.cos(yaw)) > 0.7
    ? Math.cos(yaw) > 0
      ? "front"
      : "back"
    : Math.sin(yaw) > 0
      ? "right"
      : "left";
}
export function sampleObject(state, now) {
  const m = state.motion;
  if (!m || now >= m.end)
    return {
      ...state.pose,
      sit: state.pose?.seated ? 1 : 0,
      values: state.values ?? {},
      moving: false,
    };
  const b = m.frames.findIndex((v) => v.at > now);
  const last = m.frames.at(-1),
    p = b < 0 ? last : m.frames[Math.max(0, b - 1)],
    q = b < 0 ? last : m.frames[b];
  const u = q.at === p.at ? 1 : clamp((now - p.at) / (q.at - p.at)),
    f = ease(u);
  const values = { ...state.values };
  if (m.uid && values[m.uid]) {
    const key = m.uid,
      v = values[key];
    const old = m.before[key] ?? {};
    values[key] = { ...old };
    if (v.held !== undefined && now >= m.contact + 550)
      values[key].held = v.held;
    if (v.amount !== undefined && now >= m.sip + 1050)
      values[key].amount = v.amount;
    if (v.on !== undefined && now >= m.contact + 550) values[key].on = v.on;
    if (
      v.occupied !== undefined &&
      now >= (v.occupied ? m.contact + 530 : m.start + 450)
    )
      values[key].occupied = v.occupied;
  }
  const dt = now - m.contact,
    t = now - m.sip;
  return {
    position: mix(p.position, q.position, q.moving ? u : f),
    yaw: angle(p.yaw, q.yaw, f),
    sit: p.sit + (q.sit - p.sit) * f,
    values,
    moving: b >= 0 && q.moving,
    op: m.op,
    uid: m.uid,
    reach:
      m.op === "toggle" || m.op === "put_down" || m.acquire
        ? ease(dt / 550) * ease((1100 - dt) / 550)
        : 0,
    grip: m.acquire
      ? ease((dt - 490) / 530)
      : m.op === "put_down"
        ? 1 - ease(dt / 570)
        : undefined,
    drink: m.op === "drink" ? ease(t / 635) * ease((1840 - t) / 630) : 0,
  };
}
