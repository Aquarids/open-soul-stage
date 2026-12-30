import { packageTypeMatches } from "./world-pack.mjs";
import { validVersion } from "../../version.mjs";
import { validateMesh } from "./dimensions.mjs";

const word = (v, n = 32) => typeof v === "string" && v.trim() && v.length <= n;
const bounded = (v, n) => Number.isFinite(v) && Math.abs(v) <= n;
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const actions = ["wave", "wait", "place", "say", "horn", "bell"];
export function npcAsset(spec, input) {
  const t = input.theme;
  check(
    spec.worlds?.[0] === "3d" &&
      !input.body &&
      !Object.keys(spec.requires).length &&
      word(t?.role) &&
      bounded(t.speed, 18) &&
      t.speed >= 0.3,
    "NPC 素材需要三维形象、类别与移动速度",
  );
  check(
    Array.isArray(t.parts) &&
      t.parts.length <= 160 &&
      Array.isArray(t.joints) &&
      t.joints.length <= 24 &&
      t.joints.every(
        (j) =>
          Array.isArray(j) &&
          j.length === 6 &&
          t.parts.some((p) => p?.[10] === j[0]) &&
          j.slice(1, 4).every((v) => bounded(v, 8)) &&
          ["wave", "roll", "look", "swing", "pedal"].includes(j[4]) &&
          bounded(j[5], 3) &&
          (j[4] !== "roll" || j[5] > 0.01),
      ),
    "NPC 关节或模型无效",
  );
  validateMesh({ parts: t.parts });
  check(
    Array.isArray(t.variants) &&
      t.variants.length > 0 &&
      t.variants.length <= 32 &&
      t.variants.every(
        (v) =>
          v &&
          Object.entries(v).every(([a, b]) =>
            [a, b].every(
              (c) => typeof c === "string" && /^[a-f0-9]{6}$/i.test(c),
            ),
          ),
      ),
    "NPC 配色无效",
  );
  check(
    Array.isArray(t.actions) &&
      t.actions.length > 0 &&
      t.actions.every((a) => actions.includes(a)),
    "NPC 动作无效",
  );
  const { parts, joints, speed, role, actions: ops, variants } = t;
  return {
    ...spec,
    layout: "npc",
    theme: { parts, joints, speed, role, actions: ops, variants },
  };
}
export function checkRoutes(town, needs = {}) {
  const routes = town.routes ?? [],
    used = new Set(),
    points = new Set();
  check(Array.isArray(routes) && routes.length <= 80, "小镇 NPC 路线无效");
  for (const r of routes) {
    check(
      word(r?.id) &&
        /^[a-z][a-z0-9_-]*$/.test(r.id) &&
        !used.has(r.id) &&
        word(r.name) &&
        packageTypeMatches(r.asset, "asset") &&
        validVersion(needs[r.asset]) &&
        (r.room === "@town" || town.lots.some((l) => l.id === r.room)) &&
        bounded(r.interval, 86400) &&
        r.interval >= 4 &&
        (!r.identity || word(r.identity)) &&
        (!r.home || word(r.home)) &&
        (!r.dwell || (bounded(r.dwell, 180) && r.dwell >= 0)) &&
        (!r.hours ||
          (Array.isArray(r.hours) &&
            r.hours.length === 2 &&
            r.hours[0] >= 0 &&
            r.hours[1] <= 24 &&
            r.hours.every(Number.isInteger) &&
            r.hours[0] < r.hours[1])),
      "NPC 路线、开放时间或素材依赖无效",
    );
    used.add(r.id);
    points.clear();
    check(
      Array.isArray(r.points) && r.points.length >= 2 && r.points.length <= 80,
      "NPC 路径需要出入口",
    );
    for (const p of r.points) {
      check(
        Array.isArray(p) &&
          p.length >= 3 &&
          p.length <= 5 &&
          p.slice(0, 3).every((v) => bounded(v, 500)) &&
          (p.length < 4 || (word(p[3]) && !points.has(p[3]))) &&
          (p.length < 5 || word(p[4], 64)),
        "NPC 路径坐标或停靠点无效",
      );
      if (p[3]) points.add(p[3]);
    }
    check(points.size, "NPC 路线未标记停靠点");
  }
  check(
    Object.keys(needs).every((id) => routes.some((r) => r.asset === id)),
    "小镇引用了未使用的 NPC 素材",
  );
}
