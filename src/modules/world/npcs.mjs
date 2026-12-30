import {
  array,
  obj,
  tool,
  oneOf,
  str,
  num,
} from "../../adapters/models/tools.mjs";
import { localDay } from "../behavior/life.mjs";
import { sampleNpc } from "./npc-motion.mjs";
import { clearPath, sampleObject } from "./object-motion.mjs";
import { surfaceSlots, vacantSlot } from "./tabletop.mjs";
import { makeItem } from "./work.mjs";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
function seed(str) {
  let n = 37;
  for (const c of str) n = (Math.imul(n, 31) + c.codePointAt(0)) >>> 0;
  return n;
}
export class NpcPlanError extends Error {}
function requirePlan(ok, reason) {
  if (!ok) throw new NpcPlanError(reason);
}
const label = (s, max) =>
  typeof s === "string" && s.trim().length > 0 && s.length <= max;
export const npcStepLimit = 32;
const cueNames = {
  say: "说",
  wait: "停留",
  bell: "按响车铃",
  horn: "鸣笛",
  wave: "挥手",
  place: "放下物品",
};
function compile(route, theme, start, steps, key) {
  const identity = route.identity ?? key;
  const track = {
    id: "npc." + identity,
    route: route.id,
    asset: route.asset,
    variant: seed(identity) % theme.variants.length,
    name: route.home ?? theme.role,
    room: route.room,
    start,
    frames: [],
    cues: [],
  };
  let at = start,
    distance = 0,
    prev,
    step = 0,
    yaw = 0;
  const frame = (point, moving = false) => ({
    point: point.slice(0, 3),
    at,
    yaw,
    distance,
    moving,
  });
  for (const point of route.points) {
    if (prev) {
      const length = dist(prev, point);
      yaw = Math.atan2(point[0] - prev[0], point[2] - prev[2]);
      if (track.frames.length === 1) track.frames[0].yaw = yaw;
      distance += length;
      at += Math.max(1, Math.round((length * 1000) / theme.speed));
    }
    track.frames.push(frame(point, !!prev));
    prev = point;
    while (step < steps.length && point[3] && steps[step].at === point[3]) {
      const v = steps[step++],
        op = v.action;
      requirePlan(theme.actions.includes(op), "这个 NPC 不支持所选动作");
      const seconds =
        v.seconds ??
        (op === "say"
          ? Math.min(12, 2 + v.text?.length * 0.19)
          : op === "wait"
            ? 8
            : 2);
      requirePlan(
        Number.isFinite(seconds) && seconds >= 1 && seconds <= 180,
        "单步停留需要 1 至 180 秒",
      );
      const cue = {
        at,
        point: point.slice(0, 3),
        action: op,
        until: at + Math.round(seconds * 1000),
      };
      if (op === "say" || op === "place") {
        requirePlan(
          label(v.text, op === "say" ? 80 : 24),
          "缺少固定台词或物品名称",
        );
        cue.text = v.text.trim();
      }
      if (op === "place") {
        requirePlan(point[4], "放置物品需要带台面的停靠点");
        cue.fixture = point[4];
      }
      track.frames.at(-1).action = op;
      track.cues.push(cue);
      at = cue.until;
      track.frames.push(frame(point));
    }
  }
  requirePlan(step === steps.length, "停靠点必须按路线顺序安排");
  track.end = at;
  return track;
}
export function npcSystem({
  worlds,
  clock,
  zone,
  assets,
  scenes,
  town,
  policy,
  sleeping,
  log,
  remember,
}) {
  const { shared: state, saveShared: save } = worlds;
  const performances = () => state.performances ?? [];
  const routeList = () => town?.()?.town?.routes ?? [];
  function catalog() {
    const modules = new Map(
      assets()
        .filter((a) => a.layout === "npc")
        .map((a) => [a.id, a.theme]),
    );
    const routes = routeList().filter((r) => modules.has(r.asset));
    return { modules, routes };
  }
  function publicOptions(rooms, attended = false, preview = false) {
    const { modules, routes } = catalog();
    const h = localDay(clock(), zone()).minute / 60;
    return routes
      .filter(
        (r) =>
          (preview || !r.hours || (h >= r.hours[0] && h < r.hours[1])) &&
          (r.room === "@town" || rooms.some((room) => room.id === r.room)) &&
          (preview || !performances().some((v) => v.route === r.id)),
      )
      .map((r) => {
        const t = modules.get(r.asset);
        return {
          route: r.id,
          room: r.room,
          nearby: attended
            ? r.points
                .filter(
                  (p) =>
                    p[3] && state.members.some((m) => near(m, r, p, 10, true)),
                )
                .map((p) => p[3])
            : undefined,
          name: r.name,
          role: r.home ?? t.role,
          actions: t.actions,
          stops: r.points.filter((p) => p[3]).map((p) => p[3]),
          surfaces: r.points.filter((p) => p[4]).map((p) => p[3]),
        };
      });
  }
  function toolFor(options, beats) {
    if (!options.length) return;
    return tool(
      "stage_npc",
      "让一位临时 NPC 沿指定路线完成一次事件，自动入场、步行或行驶、依次执行 steps 后离开。按 stops 的顺序安排，可重复同一站。at 填站名，action 取该路线的 actions。say 的 text 是当场台词，place 只能在 surfaces 放下 text 指定的一件普通物品。seconds 是停留秒数。可选 reply 是有人当面搭话时只回答一次的固定短句。replyAfter 指明完成第几步后才可应答，默认等第一句台词说完，填 0 表示入场就能应答。不要提前泄露后续信息。" +
        (beats
          ? "beatId 选择同一地点、尚可演绎的故事事件。只演出该事件，不能添加额外公告。"
          : "确有公共活动才填 announcement，先发布不点名的活动预告，留出 leadSeconds 再出场。"),
      {
        route: oneOf(...options.map((v) => v.route)),
        ...(beats
          ? { beatId: oneOf(...beats.map((b) => b.id)) }
          : { announcement: str }),
        leadSeconds: num,
        reply: str,
        replyAfter: { type: "integer", minimum: 0, maximum: npcStepLimit },
        steps: {
          ...array(
            obj(
              {
                at: str,
                action: oneOf(...Object.keys(cueNames)),
                text: str,
                seconds: num,
              },
              ["at", "action"],
            ),
          ),
          minItems: 1,
          maxItems: npcStepLimit,
        },
      },
      beats ? ["route", "steps", "beatId"] : ["route", "steps"],
    );
  }
  function stage(
    plan,
    allowed,
    now,
    { preview = false, until = Infinity } = {},
  ) {
    const { modules, routes } = catalog(),
      r = routes.find((r) => r.id === plan.route);
    requirePlan(
      r &&
        allowed.some((v) => v.route === r.id) &&
        (preview || !performances().some((v) => v.route === r.id)),
      "NPC 路线不可用或正在演出",
    );
    const theme = modules.get(r.asset);
    const { steps, reply, announcement } = plan;
    requirePlan(
      Array.isArray(steps) &&
        steps.length &&
        steps.length <= npcStepLimit &&
        steps.every((v) => v && typeof v === "object"),
      "NPC 动作数量超出限制或格式无效",
    );
    requirePlan(
      !reply || (theme.actions.includes("say") && label(reply, 60)),
      "该 NPC 无法答话",
    );
    requirePlan(
      !announcement || (r.room !== "@town" && label(announcement, 100)),
      "无效的活动公告",
    );
    const lead = plan.leadSeconds ?? (announcement ? 90 : 0);
    requirePlan(
      Number.isFinite(lead) && lead >= 0 && lead <= 3600,
      "NPC 到场时间无效",
    );
    const track = compile(
      r,
      theme,
      now + Math.round(lead * 1000),
      steps,
      r.id + "-" + (state.serial + 1) + "-" + now,
    );
    requirePlan(
      ![reply, announcement, ...track.cues.map((v) => v.text)].some(
        (txt) => txt && state.members.some((m) => txt.includes(m.name)),
      ),
      "NPC 不能替居民决定行动或点名邀请",
    );
    if (track.cues.some((v) => v.action === "place")) {
      requirePlan(
        !worlds
          .pack()
          .world.blockedActions.some((v) => ["place_item", "use"].includes(v)),
        "当前世界不允许放置物品",
      );
      for (const cue of track.cues.filter((v) => v.action === "place"))
        requirePlan(fixture(track, cue), "对应置物台不可用");
    }
    if (reply) {
      const after =
        plan.replyAfter ?? track.cues.findIndex((c) => c.action === "say") + 1;
      requirePlan(
        Number.isInteger(after) && after >= 0 && after <= track.cues.length,
        "应答生效步骤超出编排范围",
      );
      track.replyAfter = after;
      track.reply = reply;
    }
    requirePlan(
      track.end <= until,
      "演出超过故事时间窗口，请缩短等待或省略 NPC",
    );
    if (preview) return;
    track.cursor = 0;
    (state.performances ??= []).push(track);
    return {
      room: r.room,
      scope: announcement ? "world" : "local",
      fact: announcement || track.name + "将经过" + r.name,
      track,
    };
  }
  function fixture(track, cue) {
    const g = scenes().find((g) => g.code === track.room),
      f = g?.objects?.find((o) => o.uid === cue.fixture);
    if (!f || !f.bounds || dist(f.approach, cue.point) > 0.65) return;
    const slots = surfaceSlots(g, f),
      items = state.values[track.room]?.[f.uid]?.placed ?? [],
      p = vacantSlot(slots, items);
    return p && { f, p, slot: slots.indexOf(p) };
  }
  function place(track, cue) {
    const point = fixture(track, cue);
    if (
      !point ||
      worlds
        .pack()
        .world.blockedActions.some((v) => ["place_item", "use"].includes(v))
    )
      return "没有找到可放下" + cue.text + "的空位";
    const { f, p, slot } = point;
    const row = ((state.values[track.room] ??= {})[f.uid] ??= {});
    (row.placed ??= []).push({
      ...makeItem(state, cue.text),
      placedBy: track.id,
      position: p,
      slot,
    });
    return "在" + f.name + "上留下了" + cue.text;
  }
  function near(m, track, point, range, hearing = false) {
    if (sleeping(m.id)) return false;
    const person = sampleObject(m.trip?.path ?? m.state, clock()).position;
    if (!person) return false;
    const lots = town?.()?.town?.lots;
    if (track.room === "@town" || m.trip) {
      const global = (loc, p) => {
        const lot = lots?.find((v) => v.id === loc);
        return lot
          ? [p[0] + lot.x, p[1], p[2] + lot.z]
          : loc === "@town"
            ? p
            : null;
      };
      const a = global(m.trip ? "@town" : m.room, person),
        b = global(track.room, point);
      return !!(a && b && dist(a, b) <= range);
    }
    if (m.room !== track.room || dist(person, point) > range) return false;
    return (
      hearing ||
      clearPath(
        person,
        point,
        (scenes().find((g) => g.code === m.room)?.objects ?? [])
          .filter((o) => o.bounds && !o.seat && !o.surface)
          .map((o) => o.bounds),
      )
    );
  }
  function deliver(track, cue, now) {
    if (cue.action === "wait") return;
    const sound = ["say", "bell", "horn"].includes(cue.action);
    const text =
      cue.action === "say"
        ? "「" + cue.text + "」"
        : cue.action === "place"
          ? place(track, cue)
          : cueNames[cue.action];
    const witnesses = state.members.filter((m) =>
      near(m, track, cue.point, sound ? 12 : 8, sound),
    );
    const fact = track.name + (cue.action === "say" ? "说" : "") + text;
    log(
      track,
      text,
      "environment",
      witnesses.map((m) => m.id),
    );
    for (const m of witnesses) {
      remember?.(m.id, "环境见闻 · " + fact, state.events.at(-1));
      m.due = Math.min(m.due, now);
    }
    if (now < cue.until)
      track.line = {
        text: cue.action === "say" ? cue.text : text,
        until: cue.until,
      };
    const s = state.narrative;
    if (s) {
      s.history.push({ at: cue.at, room: track.room, fact });
      s.history = s.history.slice(-24);
    }
  }
  function respond(m, to) {
    if (!state.running || typeof to !== "string" || !to.startsWith("npc."))
      return;
    const t = performances().find((t) => t.id === to && t.reply);
    const now = clock(),
      p = t && sampleNpc(t, now);
    if (
      !p ||
      (t.replyAfter && now < t.cues[t.replyAfter - 1].until) ||
      !near(m, t, p.position, 10, true)
    )
      return;
    const reply = t.reply;
    delete t.reply;
    deliver(
      t,
      {
        action: "say",
        text: reply,
        point: p.position,
        at: now,
        until: Math.min(t.end, now + 4500),
      },
      now,
    );
  }
  function tick() {
    if (!performances().length || !state.running) return;
    const now = clock();
    let changed = false;
    const { routes } = catalog();
    const remaining = [];
    for (const t of performances()) {
      if (!routes.some((r) => r.id === t.route && r.asset === t.asset)) {
        changed = true;
        continue;
      }
      while (t.cursor < t.cues.length && t.cues[t.cursor].at <= now) {
        const c = t.cues[t.cursor++];
        if (
          c.action === "place" ||
          now < c.until + Math.min(1000 * (worlds.rate?.() ?? 1), 15000)
        )
          deliver(t, c, now);
        changed = true;
      }
      if (t.end > now) remaining.push(t);
      else changed = true;
    }
    if (changed) {
      state.performances = remaining;
      save();
    }
  }
  let last, key, flow;
  const ambient = new Map();
  function population() {
    const now = clock(),
      layout = town?.();
    if (!layout?.town?.routes?.length) return [];
    const running = performances();
    const { modules, routes } = catalog();
    const stamp = [
      worlds.current().id,
      Math.floor(now / 60000),
      state.weather,
      routes.length,
      running.length,
    ].join("/");
    if (stamp !== key || layout !== last) {
      if (last !== layout || key?.split("/")[0] !== String(worlds.current().id))
        ambient.clear();
      const hour = Math.floor(localDay(now, zone()).minute / 60);
      const input = {
        hour,
        weather: state.weather,
        routes: routes.length,
        active: running.length,
      };
      flow = {
        density:
          (hour < 6 || hour >= 23 ? 0.21 : hour < 8 || hour >= 20 ? 0.65 : 1) *
          (["rain", "snow"].includes(state.weather) ? 0.58 : 1),
        linger: 1,
        hour,
        ...policy?.(undefined, "npc", input),
      };
      last = layout;
      key = stamp;
    }
    const tracks = state.running
      ? running.filter((v) => v.start <= now && v.end > now)
      : [];
    for (const r of routes) {
      const existing = ambient.get(r.id);
      if (
        existing &&
        existing.end > now &&
        existing.start <= now &&
        !tracks.some((t) => t.route === r.id)
      ) {
        tracks.push(existing);
        continue;
      }
      ambient.delete(r.id);
      if (
        !flow.density ||
        (r.hours && (flow.hour < r.hours[0] || flow.hour >= r.hours[1]))
      )
        continue;
      const theme = modules.get(r.asset);
      const dwell = r.dwell
        ? [
            {
              at: r.points.find((p) => p[3])[3],
              action: "wait",
              seconds: Math.max(1, Math.min(180, r.dwell * flow.linger)),
            },
          ]
        : [];
      const length = compile(r, theme, 0, dwell, "").end;
      const gap = Math.round(
        Math.max((r.interval * 1000) / flow.density, length + 1800),
      );
      const start =
        Math.floor((now + (seed(r.id) % gap)) / gap) * gap - (seed(r.id) % gap);
      if (
        now >= start + length ||
        running.some(
          (t) => t.route === r.id && t.start < start + length && t.end > start,
        )
      )
        continue;
      const extra = compile(r, theme, start, dwell, r.id + "-" + start);
      ambient.set(r.id, extra);
      tracks.push(extra);
    }
    return tracks;
  }
  function view(room) {
    if (room?.startsWith("home:")) return;
    const list = population().filter((t) => !room || room === t.room);
    if (!list.length) return;
    const { modules } = catalog();
    const models = Object.fromEntries(
      [...new Set(list.map((t) => t.asset))].map((id) => [id, modules.get(id)]),
    );
    return {
      models,
      tracks: list
        .filter((t) => models[t.asset])
        .map(
          ({ id, asset, variant, start, end, room, name, frames, line }) => ({
            id,
            asset,
            variant,
            start,
            end,
            room,
            name,
            frames,
            line,
          }),
        ),
    };
  }
  function nearby(m) {
    if (m.room.startsWith("home:") && !m.trip) return [];
    const now = clock();
    return population()
      .flatMap((t) => {
        const p = sampleNpc(t, now);
        if (!p || !near(m, t, p.position, 9)) return [];
        return [
          {
            name: t.name,
            id: t.cursor != null ? t.id : undefined,
            activity: p.moving ? "经过" : cueNames[p.action],
            line: t.line?.until > now ? t.line.text : undefined,
          },
        ];
      })
      .slice(0, 6);
  }
  return {
    publicOptions,
    toolFor,
    stage,
    view,
    nearby,
    tick,
    respond,
  };
}
