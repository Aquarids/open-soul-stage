import {
  array,
  int,
  num,
  obj,
  oneOf,
  str,
  tool,
} from "../../adapters/models/tools.mjs";
import {
  localDay,
  localStamp,
  lifeView,
  recordLife,
  advanceLife,
} from "../behavior/life.mjs";
import { cognitiveLoad, scheduleRest } from "../memory/cognition.mjs";
import { consumeItem, makeItem } from "./work.mjs";
import { portion } from "./inventory.mjs";
import { roomKey, roomNames } from "./interiors.mjs";

const minute = 60000;
const edible = new Set(["meal", "snack", "drink"]);
const kinds = new Set([
  "cook",
  "drink",
  "prepare",
  "rest",
  "read",
  "work",
  "wash",
]);
const names = { meal: "吃了", snack: "吃了", drink: "喝了" };
const short = (v) => (typeof v === "string" ? v.trim().slice(0, 60) : "");
export function routines(m, rooms, opportunities, blocked) {
  const choices = new Map();
  const allow = (...actions) => !actions.some((k) => blocked.includes(k));
  if (
    rooms.length &&
    allow("sleep") &&
    (m.room.startsWith("home:" + m.id) || allow("travel"))
  )
    choices.set("sleep", {
      kind: "sleep",
      title: "回卧室睡觉",
      key: rooms.some((r) => roomKey(r) === "bedroom") ? "bedroom" : "home",
    });
  choices.set("awake", { kind: "awake", title: "保持清醒，独处或熬夜" });
  const consume = (id, name, kind, info) => {
    if (edible.has(kind) && allow("consume", kind))
      choices.set("consume:" + id, {
        kind: "consume",
        title: names[kind] + name,
        ...info,
      });
  };
  for (const v of m.bag)
    if ((v.remaining ?? 1) > 0)
      consume(v.id, v.name, v.kind, {
        itemId: v.id,
        remaining: v.remaining ?? 1,
      });
  if (
    !allow("activity", "use", "approach") ||
    (!m.room.startsWith("home:" + m.id) && !allow("travel"))
  )
    return choices;
  for (const g of rooms) {
    const key = roomKey(g) ?? "home";
    const fixtures = (g.objects ?? []).filter(
      (o) => o.actions.includes("approach") || o.actions.includes("sit"),
    );
    for (const option of opportunities?.(m.id, g.code, fixtures) ?? []) {
      const { kind, title, product, objectId } = option;
      if (
        !kinds.has(kind) ||
        !allow(kind) ||
        (product && !allow(option.productType ?? portion(product))) ||
        !fixtures.some((o) => o.uid === objectId)
      )
        continue;
      const code = key + "." + kind;
      if (choices.has(code)) continue;
      const productType =
        option.productType ?? (product ? portion(product) : undefined);
      choices.set(code, { kind, title, product, productType, key, objectId });
      if (product) consume(code, product, productType, { source: code });
    }
  }
  return choices;
}
export function absenceRequest(
  m,
  profile,
  from,
  to,
  zone,
  options,
  realm,
  weather,
  sleepMinutes,
  cognition,
) {
  const span = Math.floor((to - from) / minute);
  const life = lifeView(m, from, zone);
  const data = {
    name: m.name,
    personality: profile?.personality,
    interests: profile?.life?.interests,
    setting: realm.setting,
    story:realm.story,
    rules: realm.rules,
    weather,
    zone,
    from: localStamp(from, from, zone).split("（")[0],
    to: localStamp(to, from, zone).split("（")[0],
    minutes: span,
    usualSleepMinutes: sleepMinutes,
    start: {
      place: m.room.startsWith("home:" + m.id)
        ? roomNames[m.room.split(":")[2] ?? "home"]
        : (m.locationName ?? "外出中"),
      needs: life.needs,
      cognition,
      feelings: life.feelings,
      awakeMinutes: life.awakeMinutes,
      lastSleepMinutes: life.lastSleepMinutes,
      foodMinutesAgo: life.minutesSinceMeal,
      waterMinutesAgo: life.minutesSinceDrink,
      recent: life.recent,
      habits: life.typicalAroundNow,
      plans: life.plans.slice(0, 5),
    },
    actions: [...options].map(([op, { title, product, remaining }]) => ({
      op,
      title,
      product,
      remaining,
    })),
  };
  const spec = tool(
    "live_interval",
    "以本次空白时段的起点为零点，提交自主决定的个人经历。after 是开始时的累计分钟偏移，minutes 是持续分钟数。制作后要另用 consume:来源 吃喝，否则成品留在背包。amount 是消耗原份的比例，不填则用完；awake 可用 note 简述自身活动。",
    {
      events: {
        ...array(
          obj(
            {
              op: oneOf(...options.keys()),
              after: int,
              minutes: int,
              amount: num,
              note: str,
            },
            ["op", "after", "minutes"],
          ),
        ),
        maxItems: 36,
      },
    },
    ["events"],
  );
  const messages = [
    {
      role: "system",
      content:
        "作为角色，从给定起点向前推演对话间隙的生活。只知道起点时的状态，不要倒推一个理想终点。依据性格、习惯、未完计划、时间、天气和当时的饥渴困意自行选择接下来怎么过，考虑前一项带来的变化。夜间按实际选择睡觉、晚睡或熬夜，只有 sleep 算睡眠，保持清醒的夜晚记录具体在做什么。可以不进食，不必满足每个需求。没有活动的时间可留白。认知疲劳达到90%时必须决定休息时长，白天也可小睡。只使用 actions 中的选项，按时间先后且不重叠，不能重复消耗不存在的物品。使用自家设施即到相应房间。不可替其他角色或用户行动、对话、赠送物品或虚构外部结果。只记录已经发生的事，除仍在睡觉外所有活动都应在区间内完成。若此时还没睡醒，填预计完整睡眠时长。跨多天时给每天留出时间。只调用工具。",
    },
    { role: "user", content: JSON.stringify(data) },
  ];
  return { messages, spec };
}
export async function inferAbsence(client, request, signal) {
  const [call] = await client.tools(request.messages, [request.spec], signal);
  if (call?.name !== "live_interval" || !Array.isArray(call.args?.events))
    throw Error("缺少离线经历");
  return call.args.events.slice(0, 36);
}

export function projectAbsence({
  m,
  options,
  from,
  to,
  zone,
  events,
  serial,
  allowSleeping = true,
  initialLoad,
  sleepMinutes = 480,
  policy,
}) {
  const state = { itemSerial: serial };
  const bag = structuredClone(m.bag),
    created = new Map(),
    rows = [];
  let cursor = from,
    room = m.room,
    rest;
  const add = (at, kind, title, extra = {}) =>
    rows.push({ at, kind, title, room, ...extra });
  function goHome(key, start) {
    const own = "home:" + m.id;
    const dest = key === "home" ? own : own + ":" + key;
    if (room !== dest && !room.startsWith(own)) {
      room = own;
      add(start, "return", "回到家");
    }
    room = dest;
  }
  let wakeAt = from - (initialLoad?.awakeMinutes ?? 0) * minute;
  let inputs = initialLoad && { ...initialLoad };
  function sleep(start, end) {
    const until = allowSleeping ? end : Math.min(end, to);
    rest = { start, until };
    add(start, "sleep", "在卧室入睡", { until });
    if (until <= to)
      add(
        until,
        "wake",
        "醒来，睡了 " + Math.round((until - start) / minute) + " 分钟",
        { minutes: (until - start) / minute },
      );
    wakeAt = cursor = until;
    if (inputs)
      inputs = {
        events: 1,
        actions: 1,
        characters: 12,
        stress: 0,
        recentSpeech: 0,
      };
  }
  function restBefore(limit) {
    if (!inputs || !options.has("sleep")) return;
    for (let stamp = cursor; stamp <= limit && stamp < to;) {
      const elapsed = (stamp - from) / minute;
      const load = cognitiveLoad(
        m.id,
        {
          ...inputs,
          awakeMinutes: Math.floor((stamp - wakeAt) / minute),
          recentSpeech: elapsed >= 15 ? 0 : inputs.recentSpeech,
          stress: inputs.stress * 2 ** (-elapsed / 4),
        },
        policy,
      );
      if (load.required) {
        const plan = scheduleRest(
          m.id,
          stamp,
          zone,
          sleepMinutes,
          load,
          policy,
          { pending: inputs.events, offline: true },
        );
        goHome(options.get("sleep").key, stamp);
        sleep(stamp, stamp + plan.minutes * minute);
        stamp = cursor;
      } else {
        if (stamp === limit) break;
        stamp = Math.min(limit, stamp + (load.percent >= 87 ? 1 : 30) * minute);
      }
    }
  }
  for (const a of events
    .filter((e) => Number.isInteger(e?.after))
    .sort((a, b) => a.after - b.after)) {
    const action = options.get(a?.op);
    if (
      !action ||
      !Number.isInteger(a.minutes) ||
      a.minutes < 1 ||
      a.minutes > 1440
    )
      continue;
    const start = from + a.after * minute,
      at = start + a.minutes * minute;
    if (start < cursor || start >= to || (at > to && action.kind !== "sleep"))
      continue;
    let { kind, title, key, product, productType, source, itemId } = action;
    restBefore(kind === "sleep" ? start - 1 : at - 1);
    if (start < cursor) continue;
    if (kind === "consume") {
      const item = source
        ? created.get(source)?.find((v) => bag.includes(v))
        : bag.find((v) => v.id === itemId);
      if (!item || !edible.has(item.kind)) continue;
      const amount = a.amount ?? item.remaining ?? 1;
      if (
        !(amount >= 0.0001 && amount <= (item.remaining ?? 1)) ||
        !Number.isFinite(amount)
      )
        continue;
      consumeItem(item, amount);
      if (!item.remaining) bag.splice(bag.indexOf(item), 1);
      add(
        at,
        item.kind,
        names[item.kind] +
          item.name +
          (item.remaining
            ? "，还剩 " + Math.round(item.remaining * 100) + "%"
            : ""),
        { amount, item: { ...item }, minutes: a.minutes },
      );
    } else {
      if (key) goHome(key, start);
      if (kind === "sleep") {
        sleep(start, at);
      } else if (product) {
        const item = makeItem(state, product, productType);
        bag.push(item);
        if (!created.has(a.op)) created.set(a.op, []);
        created.get(a.op).push(item);
        add(at, kind, "做好了" + product, {
          item: { ...item },
          minutes: a.minutes,
        });
      } else {
        if (kind === "awake") title = short(a.note) || "保持清醒";
        else if (kind === "drink") title = "接水喝了";
        else if (
          kind === "read" ||
          kind === "wash" ||
          kind === "rest" ||
          kind === "work"
        )
          title = short(a.note) || title + "结束";
        add(at, kind, title, { minutes: a.minutes });
      }
    }
    if (inputs && kind !== "sleep") {
      inputs.events++;
      inputs.actions++;
      inputs.characters += rows.at(-1).title.length + 7;
    }
    cursor = at;
  }
  restBefore(to);
  return { rows, room, rest, bag, itemSerial: state.itemSerial };
}

export function applyHistory(
  m,
  baseline,
  rows,
  finish,
  zone,
  feelings,
  policy,
) {
  const life = structuredClone(baseline);
  const newer = { ...m, life };
  for (const row of rows) {
    advanceLife(newer, row.at, zone, {
      asleep: life.asleepSince != null,
      active: false,
      atHome: row.room.startsWith("home:" + m.id),
      indoor: row.room.startsWith("home:"),
      metrics: life.metrics,
      policy,
    });
    recordLife(newer, row.at, zone, row.kind, row.title, row);
    if (row.kind !== "walk" && row.kind !== "social" && life.history[0])
      life.history[0].offline = true;
  }
  advanceLife(newer, finish, zone, {
    ...feelings,
    asleep: life.asleepSince != null,
    active: false,
    atHome: m.room.startsWith("home:" + m.id),
    indoor: m.room.startsWith("home:"),
    policy,
  });
  m.life = life;
  m.due = Math.min(m.due, newer.due);
}

export function localPlan(m, options, from, to, zone, sleepMinutes) {
  const l = m.life,
    result = [];
  const available = [...options.keys()];
  let fatigue =
    l.metrics.fatigue ??
    Math.min(100, Math.max(0, ((from - l.awake) / 3600000) * 5));
  let hunger = l.metrics.hunger ?? 0,
    thirst = l.metrics.thirst ?? 0;
  const byKind = (k) => available.find((v) => options.get(v).kind === k);
  const bag = [...m.bag];
  const total = (to - from) / minute;
  const recentSleeps = (l.habits.sleep ?? []).slice(-5);
  const pace = l.day.pace ?? 1;
  const nightStart = recentSleeps.length
    ? recentSleeps.at(-1).time
    : Math.round(22 * 60 * pace);
  let last = 0;
  for (let after = 0; after < total; after += 20) {
    const stamp = from + after * minute,
      local = localDay(stamp, zone).minute;
    const hours = (after - last) / 60;
    fatigue = Math.min(100, fatigue + hours * 5);
    thirst += 11 * hours;
    hunger += 8 * hours;
    last = after;
    if (
      options.has("sleep") &&
      fatigue >= 45 &&
      (local + 1440 - nightStart) % 1440 < 480
    ) {
      const duration = Math.round(
        (l.sleptMinutes > 240 ? l.sleptMinutes : sleepMinutes) / pace,
      );
      result.push({
        op: "sleep",
        after,
        minutes: Math.min(1440, Math.max(1, duration)),
      });
      after += duration;
      last = after;
      fatigue = Math.max(0, fatigue - (11 * duration) / 60);
      thirst += duration * 0.055;
      hunger += duration * 0.053;
      continue;
    }
    const kind =
      thirst >= 76 && (byKind("drink") || bag.some((v) => v.kind === "drink"))
        ? "drink"
        : hunger >= 73
          ? "meal"
          : null;
    if (!kind) continue;
    const i = bag.findIndex(
      (v) => v.kind === kind || (kind === "meal" && v.kind === "snack"),
    );
    let op,
      amount = 1;
    if (i >= 0 && options.has("consume:" + bag[i].id)) {
      const v = bag.splice(i, 1)[0];
      op = "consume:" + v.id;
      amount = v.remaining ?? 1;
    } else if (kind === "drink") op = byKind("drink");
    else {
      const cook = byKind("cook");
      if (cook && options.has("consume:" + cook) && after + 25 < total) {
        result.push({ op: cook, after, minutes: 20 });
        after += 20;
        op = "consume:" + cook;
      }
    }
    if (!op) continue;
    result.push({ op, after, minutes: kind === "drink" ? 1 : 5 });
    if (kind === "drink") thirst -= 48 * amount;
    else hunger -= 50 * amount;
  }
  return result;
}

export function recordAbsence(
  m,
  rows,
  { state, worlds, remember, recordRest },
) {
  for (const e of rows) {
    const text = "离线推演 · " + e.title;
    const row = {
      worldId: worlds.id(),
      saveId: worlds.current().id,
      n: ++state.serial,
      actor: m.id,
      name: m.name,
      room: e.room,
      at: e.at,
      kind: "action",
      text,
      offline: true,
      audience: [m.id],
    };
    state.events.push(row);
    worlds.recordResult(
      { id: m.id, room: e.room },
      e.at,
      e.item && e.amount ? "consume" : e.kind,
      text,
      { offline: true, minutes: e.minutes, amount: e.amount, item: e.item },
    );
    remember?.(m.id, text, row);
    if (e.kind === "sleep") recordRest(m.id, e.at, e.until);
  }
  state.events = state.events.slice(-180);
}

export function offlineLife({
  worlds,
  clock,
  zone,
  settings,
  provider,
  lastDialogue,
  blocked,
  character,
  houseRooms,
  opportunities,
  captureLife,
  replayLife,
  workload,
  policy,
  remember,
  recordRest,
  move,
  transaction,
}) {
  const state = worlds.shared;
  const pending = new Map();
  const current = () => (state.away ??= {});
  function mark(m, now, through = current()[m.id]?.through) {
    if (!m.life || !captureLife) return;
    current()[m.id] = {
      at: now,
      through,
      weather: state.weather,
      life: structuredClone(m.life),
      body: captureLife(m.id),
    };
  }
  function changed(m, base) {
    return (
      Math.max(m.last ?? 0, ...Object.values(m.life?.last ?? {})) > base.at
    );
  }
  function update(m, now) {
    if (!captureLife) return false;
    const base = current()[m.id];
    if (
      !base ||
      changed(m, base) ||
      base.at > now ||
      (now - base.at >= minute && blocked(m))
    ) {
      mark(m, now);
      return true;
    }
    return false;
  }
  async function restore(m, to, config, saveId, restarting) {
    const base = current()[m.id];
    if (
      !base ||
      !config.offlineMinutes ||
      changed(m, base) ||
      blocked(m, restarting)
    ) {
      mark(m, to);
      return 0;
    }
    const dialogue = lastDialogue(m);
    if (
      !dialogue ||
      to - Math.max(dialogue, base.through ?? 0) <=
        config.offlineMinutes * minute
    )
      return 0;
    const from = Math.max(base.at, dialogue),
      tz = zone(),
      epoch = m.epoch,
      realm = worlds.context(m.id);
    if (to - from < minute) return 0;
    const options = routines(
      m,
      houseRooms(m.id),
      opportunities,
      realm.blockedActions,
    );
    const atStart = { ...m, life: base.life };
    const initialLoad = workload?.(m.id, from, base.life.awake);
    let events;
    const model = config.offlineModel ? provider() : null;
    if (model) {
      try {
        const input = absenceRequest(
          atStart,
          character(m.id),
          from,
          to,
          tz,
          options,
          realm,
          base.weather,
          config.sleepMinutes,
          initialLoad && cognitiveLoad(m.id, initialLoad, policy),
        );
        events = await inferAbsence(model, input, AbortSignal.timeout(18000));
      } catch (e) {
        console.warn("[offline-life]", m.name, e.code ?? e.name);
      }
    }
    if (
      worlds.current().id !== saveId ||
      current()[m.id] !== base ||
      !state.members.includes(m) ||
      epoch !== m.epoch ||
      changed(m, base) ||
      lastDialogue(m) !== dialogue ||
      blocked(m, restarting) ||
      zone() !== tz
    )
      return 0;
    const plan = projectAbsence({
      m,
      options,
      from,
      to,
      zone: tz,
      initialLoad,
      policy,
      sleepMinutes: config.sleepMinutes,
      events:
        events ??
        localPlan(atStart, options, from, to, tz, config.sleepMinutes),
      serial: state.itemSerial ?? 0,
    });
    if (!plan.rows.length) {
      mark(m, to, to);
      return 0;
    }
    transaction(m, () => {
      const finish = clock();
      const feelings = replayLife(m.id, base.body, plan.rows, tz, finish);
      if (plan.room !== m.room || plan.rest)
        move(m, plan.room, plan.rest?.until > finish);
      m.bag = plan.bag;
      state.itemSerial = plan.itemSerial;
      m.epoch++;
      applyHistory(m, base.life, plan.rows, finish, tz, feelings, policy);
      recordAbsence(m, plan.rows, {
        state,
        worlds,
        remember,
        recordRest,
      });
      mark(m, finish, finish);
    });
    console.info(
      "[offline-life]",
      m.name,
      Math.floor((to - from) / minute),
      events ? "model" : "local",
      plan.rows.length,
    );
    return plan.rows.length;
  }
  async function resume(select, restarting = false) {
    const to = clock(),
      config = settings(),
      saveId = worlds.current().id;
    const count = await Promise.all(
      state.members.filter(select).map((m) => {
        if (!pending.has(m.id)) {
          const task = restore(m, to, config, saveId, restarting)
            .catch((e) => {
              console.warn("[offline-life]", m.name, e.message?.slice(0, 120));
              return 0;
            })
            .finally(() => pending.delete(m.id));
          pending.set(m.id, task);
        }
        return pending.get(m.id);
      }),
    );
    if (worlds.current().id === saveId) worlds.saveShared();
    return count.reduce((a, b) => a + b, 0);
  }
  return {
    update,
    woke: mark,
    busy: (id) => pending.has(id),
    restart(select) {
      const delay = settings().offlineMinutes * minute;
      if (!delay) return Promise.resolve(0);
      return resume(
        (m) => select(m) && clock() - current()[m.id]?.at > delay,
        true,
      );
    },
    checkIn: (select = () => true) => resume(select),
    pending: () => (pending.size ? Promise.all(pending.values()) : undefined),
  };
}
