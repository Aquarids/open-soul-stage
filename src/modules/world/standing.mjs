import {
  floorAt,
  planRoute,
  sampleObject,
  ObjectStateError,
} from "./object-motion.mjs";

export function standing(scene, members, self, now) {
  const peers = members.flatMap((p) => {
    if (p === self) return [];
    const arriving = p.trip?.target === self.room;
    if (!arriving && (p.room !== self.room || p.trip)) return [];
    const dest = (arriving ? p.trip.arrival : p.state).pose.position;
    const current = arriving ? null : sampleObject(p.state, now).position;
    const moving = arriving || p.state.motion?.end > now;
    return [{ id: p.id, name: p.name, dest, current, moving }];
  });
  const gap = Math.max(0.55, (scene.navigation?.radius ?? 0.28) * 2);
  function blocker(point) {
    if (!point) return;
    for (const p of peers) {
      const near = (v) =>
        v && Math.hypot(point[0] - v[0], point[2] - v[2]) < gap;
      if (near(p.dest))
        return {
          id: p.id,
          name: p.name,
          status: p.moving ? "正在前往" : "已占用",
        };
      if (near(p.current))
        return { id: p.id, name: p.name, status: "正在离开" };
    }
  }
  function choices() {
    const available = {},
      occupied = {},
      beside = {};
    for (const [id, pos] of Object.entries(scene.positions)) {
      const other = blocker(pos);
      if (other) occupied[id] = other;
      else available[id] = pos;
    }
    const from =
      scene.objects?.find((o) => o.uid === self.state.pose.seated)?.approach ??
      self.state.pose.position;
    for (const p of peers) {
      const step = Math.max(0.94, gap + 0.18);
      let count = 0;
      for (const [side, dx, dz] of [
        ["左侧", -1, 0],
        ["右侧", 1, 0],
        ["前方", 0, 1],
        ["后方", 0, -1],
      ]) {
        const x = p.dest[0] + dx * step,
          z = p.dest[2] + dz * step;
        const pos = [x, floorAt(scene.navigation, x, z), z];
        if (blocker(pos)) continue;
        try {
          planRoute(scene.navigation, scene.objects ?? [], from, pos);
        } catch (e) {
          if (e instanceof ObjectStateError) continue;
          throw e;
        }
        const key = "beside:" + p.id + ":" + side;
        available[key] = pos;
        beside[key] = p.name + (p.moving ? "目的地的" : "的") + side;
        if (++count === 2) break;
      }
    }
    return { available, occupied, beside };
  }
  return { blocker, choices };
}
export class PositionConflict extends ObjectStateError {
  constructor(target, occupant) {
    super(
      occupant
        ? occupant.name + occupant.status + "，该位置不可用"
        : "该位置或物件已变化，请重新选择",
    );
    this.code = "position_conflict";
    this.target = target;
    this.occupant = occupant;
  }
}
