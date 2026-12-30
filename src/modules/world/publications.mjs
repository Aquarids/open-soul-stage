import { localDay } from "../behavior/life.mjs";

const dayMs = 86400000;
export function yesterday(at, zone) {
  return new Date(Date.parse(localDay(at, zone).day) - dayMs)
    .toISOString()
    .slice(0, 10);
}
export function dayRange(day, zone) {
  const date = Date.parse(day);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day
  )
    throw RangeError("日期无效");
  function start(utc) {
    const target = new Date(utc).toISOString().slice(0, 10);
    let lo = utc - dayMs,
      hi = utc + dayMs;
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      if (localDay(mid, zone).day < target) lo = mid;
      else hi = mid;
    }
    return hi;
  }
  return [start(date), start(date + dayMs)];
}

const rank = {
  submit_item: 10,
  gift: 9,
  received: 9,
  environment: 9,
  edit_item: 7,
  plan: 6,
  visit: 5,
  consume: 4,
  activity: 3,
  collect: 2,
  action: 1,
};
function highlights(rows, limit) {
  const best = [];
  const seen = new Set();
  const timed = rows.filter(
    (r) =>
      r.kind !== "speech" &&
      r.kind !== "progress" &&
      !/^(?:歇一会儿结束|离开了这里|走近|出发前往|前往|步行前往|停下了|开始)/.test(
        r.text,
      ),
  );
  while (best.length < limit) {
    let highest = -1,
      pick;
    for (const row of timed) {
      if (seen.has(row.name + " " + row.text)) continue;
      const spread = best.reduce(
        (n, b) => Math.min(n, Math.abs(b.at - row.at) / 10800000),
        1,
      );
      const diversity = best.some((b) => b.name === row.name) ? 0 : 2;
      const completion =
        row.kind === "visit" && row.text.includes("的家") ? -4 : 0;
      const score =
        completion +
        (rank[row.kind] ?? 1) +
        spread * 6 +
        diversity -
        best.filter((b) => b.kind === row.kind).length * 2;
      if (score > highest) {
        highest = score;
        pick = row;
      }
    }
    if (!pick) break;
    best.push(pick);
    seen.add(pick.name + " " + pick.text);
  }
  return best.sort((a, b) => a.at - b.at);
}
const groupOf = (kind) => {
  if (["plan", "progress"].includes(kind)) return "plan";
  if (["gift", "received"].includes(kind)) return "exchange";
  if (["edit_item", "submit_item"].includes(kind)) return "work";
  return "action";
};
export function issue({
  program,
  day,
  zone,
  title,
  actor,
  actions,
  events,
  replies,
}) {
  const personal = program.scope === "character";
  const enabled = new Set(program.sections);
  const people = new Set();
  const works = new Map(),
    rows = [];
  const add = (row) => rows.push({ ...row, time: localDay(row.at, zone).time });
  for (const row of actions) {
    const { at, room, kind, actor: owner, name, title: text } = row;
    if (["skill", "failed"].includes(kind)) continue;
    if (
      personal
        ? owner !== actor
        : room.startsWith("home:") ||
          ["plan", "progress", "received"].includes(kind)
    )
      continue;
    const group = groupOf(kind);
    if (!enabled.has(group === "work" && !personal ? "action" : group))
      continue;
    people.add(owner);
    const detail =
      personal && ["plan", "work"].includes(group)
        ? JSON.parse(row.detail)
        : null;
    const item = detail?.item;
    if (item?.content)
      works.set(item.id, {
        name: item.name,
        content: item.content,
        version: item.version,
        delivered: kind === "submit_item",
        time: localDay(at, zone).time,
      });
    add({ at, name, kind, text, progress: detail?.plan?.progress });
  }
  for (const row of events) {
    if (!enabled.has(row.kind) || !["environment", "speech"].includes(row.kind))
      continue;
    if (row.actor === "user" || (personal && row.actor !== actor)) continue;
    if (row.kind === "speech") people.add(row.actor);
    add({ at: row.at, name: row.name, kind: row.kind, text: row.text });
  }
  rows.sort((a, b) => a.at - b.at);
  const speech = rows.filter((r) => r.kind === "speech");
  const actionsDone = rows.filter(
    (r) => !["speech", "environment", "progress", "plan"].includes(r.kind),
  );

  const exchanges = actionsDone.filter(
    (r) => r.kind === "gift" || r.kind === "received",
  ).length;
  const count = personal && enabled.has("contact") ? replies : 0;
  return {
    title,
    day,
    zone,
    personal,
    name: program.name,
    accent: program.accent,
    stats: personal
      ? [
          ["我的行动", actionsDone.length],
          ["往来", exchanges],
          ["公开发言", speech.length],
          ...(enabled.has("contact") ? [["私聊回复", count]] : []),
        ]
      : [
          ["活跃角色", people.size],
          ["公开发言", speech.length],
          ["物品转交", exchanges],
          ["环境事件", rows.filter((r) => r.kind === "environment").length],
        ],
    entries: highlights(rows, program.highlights),
    works: [...works.values()],
    rows,
  };
}
