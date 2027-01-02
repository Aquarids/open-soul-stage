import { activityView } from "../world/activity.mjs";
import {
  array,
  int,
  num,
  obj,
  oneOf,
  str,
} from "../../adapters/models/tools.mjs";

const minute = 60000;
const hour = 60 * minute;
const clamp = (v, low = 0, high = 100) => Math.max(low, Math.min(high, v));
const minutes = (now, at) =>
  at == null ? undefined : Math.max(0, Math.floor((now - at) / minute));
const clean = (text) =>
  typeof text === "string" ? text.trim().slice(0, 100) : "";
const calendar = new Map();
export function localDay(now, zone = "UTC") {
  let fmt = calendar.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "short",
    });
    calendar.set(zone, fmt);
  }
  const [day, time] = fmt.format(new Date(now)).split(" ");
  const [h, m] = time.split(":").map(Number);
  return { day, time, minute: h * 60 + m };
}

export function localStamp(at, now, zone) {
  const event = localDay(at, zone);
  const days =
    (Date.parse(localDay(now, zone).day) - Date.parse(event.day)) / 86400000;
  const label =
    days === 0 ? "今天" : days === 1 ? "昨天" : days === 2 ? "前天" : "";
  return event.day + " " + event.time + (label ? "（" + label + "）" : "");
}

export const lifeFields = {
  plans: array(
    obj(
      {
        id: int,
        goal: str,
        progress: str,
        nextStep: str,
        priority: oneOf("high", "normal", "low"),
        state: oneOf("active", "later", "paused", "done", "drop"),
        afterMinutes: num,
      },
      ["state"],
    ),
  ),
  reconsiderMinutes: num,
  durationMinutes: num,
  intent: {
    type: "string",
    description:
      "这次具体想做什么，包括做法、份量或期望达到的状态，供天理判断所需时间。",
  },
  pace: oneOf("quick", "normal", "leisurely"),
};

export const lifeRule = [
  "bag 是随身携带的物品，itemsOnSurface 是实际摆在台面上的物品。只有站到台面旁，才可用 place 放下或 take 拿走。物品放下后才可说已经摆好，自己或同伴拿起后才能吃喝。",
  "离线推演是你独处时亲身经历的事，正常回忆，不向对方提系统、离线或推演过程。说到自己今天做过什么，先核对 life.today。intake 是你实际吃喝的时间与内容，收到、赠送、讨论和吃喝是不同事件。按当地日期区分今天和昨天，午睡或离开房间不代表过了一天；记忆的 when 是记录时间，摘要可能涵盖更早的经历。needs 为 0 到 100 的当前身体感受，数值很低意味着需求已经满足。",
  "你有自己的生活。自主活动没有新发言时，不要向访客汇报或无端召唤同伴。想起某人、想尝试一项爱好，或只是独处，都可以由自己发起。先看 life 中的身体感受、情绪、作息、经历、同伴关系和未完打算，再决定此刻最想做什么。习惯是过去的记录，感受有时会冲突，都不是命令。可以改变主意，也可以继续安静做事。无需对外播报生活状态或计划。",
  "life.firstToday 或 life.justWoke 时结合 previousDay 的经历和今天的处境想想今天想做的事，可有可无。用 plans 只提交有变化的意图，新增用 goal 和 priority(high/normal/low)，更新用已有 id，progress 记实际进度，nextStep 记下一步。life.closed 是已结束的计划。state=active 当前专注，later 择机或 afterMinutes 分钟后再想（不填保留原时间，填 0 取消，due=true 表示已到复看时间），paused 暂停，done 已经完成，drop 放弃。只凭现场或执行回执确认完成。准备工作与未来的约定可以分开记，准备好后仍想赴约可保留 later 并指定复看时间。聊天不会取消打算，插曲结束后自己决定是否恢复。",
  "activityUpdates 是到达、执行结果或开放活动的进度提醒。用真实完成结果更新计划，再决定是否继续、换个打算或结束。想先回应再行动时，next=continue。开始活动可附 intent 和 pace，durationMinutes 只是时间意愿。finite 由天理判断进度，做饭完成后才得到食物，是否吃由你自己决定。open 没有固定结束时间，结合兴趣、注意、体力和周围变化决定继续、finish 完成、pause 暂停或 stop 放弃。在原地点可 resume 恢复。wait 允许活动继续进行。时间没有到或只说了要做时不能当作完成。",
  "要做就调用动作，可不说话。活动未结束可边聊边做，不必重复启动。确有下一步才用 next=continue，否则用 reconsiderMinutes 表示隔几分钟再考虑。重要事件会提前唤起。睡觉用 sleep，可选 durationMinutes。食物只能从现场取得或制作，再选 edibles 里的一项实际吃喝。根据 needs 和感受考虑身体状况；一条路走不通时，优先考虑其他可行途径，查看当前 activities 以及其他地点的 services。闲聊、走近、记忆里的物品都不会消除饥渴。",
].join("");

function daily(id, day) {
  let seed = 0;
  for (const c of id + day)
    seed = (Math.imul(seed, 31) + c.codePointAt(0)) >>> 0;
  return {
    day,
    pace: 0.92 + ((Math.imul(seed, 2654435761) >>> 0) % 17) / 100,
    actions: 0,
    walks: 0,
    conversations: 0,
    highlights: [],
  };
}

export function beginLife(m, now, zone) {
  const { day } = localDay(now, zone);
  const l = (m.life ??= {
    at: now,
    awake: now,
    hereSince: now,
    day: daily(m.id, day),
    habits: {},
    last: {},
    plans: [],
    serial: 0,
    boredom: 12,
    loneliness: 12,
    socialLoad: 0,
    curiosity: 42,
    history: [],
    visits: [],
    signals: [],
    metrics: {},
    patterns: [],
    contacts: {},
    comfort: 60,
  });
  if (l.day.day !== day) {
    l.yesterday = l.day;
    l.day = daily(m.id, day);
  }
  return l;
}

const rhythmNames = {
  return: "回家",
  sleep: "睡觉",
  wake: "起床",
  meal: "用餐",
  wash: "洗漱",
  read: "读书",
  work: "工作",
  out: "出门",
};
export function recordLife(m, now, zone, kind, title, details = {}) {
  const l = beginLife(m, now, zone);
  const date = localDay(now, zone);
  l.last[kind] = now;
  if (kind === "sleep") l.asleepSince = now;
  if (kind === "wake") {
    l.at = now;
    l.sleptMinutes = details.minutes ?? minutes(now, l.asleepSince);
    l.awake = now;
    delete l.asleepSince;
    l.justWoke = true;
    l.socialLoad = 0;
    l.boredom = 5;
    l.curiosity = clamp(42 + (l.day.pace - 1) * 150);
  }
  if (kind === "social") {
    if (details.peer) l.contacts[details.peer] = now;
    l.day.conversations++;
    l.loneliness = clamp(l.loneliness - 16);
    l.socialLoad = clamp(l.socialLoad + 6);
    l.boredom = clamp(l.boredom - 7);
    return;
  }
  if (kind === "walk") l.day.walks++;
  if (["return", "out", "arrival"].includes(kind)) {
    l.hereSince = now;
    l.visits = [
      { place: title, day: date.day, time: date.time },
      ...l.visits.filter((v) => v.place !== title),
    ].slice(0, 6);
  }
  if (kind === "out") l.outSince = now;
  if (kind === "return") delete l.outSince;
  if (kind === "drink" || kind === "meal" || kind === "snack") {
    l.last[kind === "drink" ? "water" : "food"] = now;
    l.day.intake = [...(l.day.intake ?? []), { time: date.time, title }].slice(
      -12,
    );
  }
  if (rhythmNames[kind]) {
    const samples = (l.habits[kind] ??= []);
    if (
      !samples.some(
        (v) => v.day === date.day && Math.abs(v.time - date.minute) < 45,
      )
    ) {
      samples.push({ day: date.day, time: date.minute });
      if (samples.length > 28) samples.shift();
    }
  }
  if (!title) return;
  l.day.actions++;
  l.boredom = clamp(l.boredom - (kind === "walk" ? 4 : 18));
  l.curiosity = clamp(l.curiosity - (kind === "arrival" ? 18 : 3));
  if (kind === "walk") return;
  if (
    [
      "arrival",
      "out",
      "read",
      "wash",
      "cook",
      "work",
      "meal",
      "snack",
      "rest",
    ].includes(kind)
  ) {
    const recent = l.patterns.find((p) => p.title === title);
    const days = [...new Set([date.day, ...(recent?.days ?? [])])].slice(0, 10);
    l.patterns = [
      { title, days },
      ...l.patterns.filter((v) => v !== recent),
    ].slice(0, 18);
  }
  const event = { at: now, time: date.time, title };
  l.history = [event, ...l.history].slice(0, 12);
  if (!["arrival", "drink"].includes(kind))
    l.day.highlights = [
      ...l.day.highlights.filter((t) => t !== title),
      title,
    ].slice(-6);
}

function rhythms(l, current) {
  const result = [];
  const { days = 2, windowMinutes = 90 } = l.patternPolicy ?? {};
  for (const [key, samples] of Object.entries(l.habits)) {
    const nearby = samples.filter(
      (v) => Math.abs(((v.time - current + 2160) % 1440) - 720) < windowMinutes,
    );
    const count = new Set(nearby.map((s) => s.day)).size;
    if (count < days) continue;
    const mean =
      current +
      nearby.reduce((s, v) => s + ((v.time - current + 2160) % 1440) - 720, 0) /
        nearby.length;
    const at = (Math.round(mean) + 1440) % 1440;
    result.push({
      activity: rhythmNames[key],
      around:
        String(Math.floor(at / 60)).padStart(2, "0") +
        ":" +
        String(at % 60).padStart(2, "0"),
      days: count,
    });
  }
  return result;
}

export function advanceLife(
  m,
  now,
  zone,
  {
    asleep,
    active,
    atHome,
    indoor,
    weather,
    signals = [],
    metrics = {},
    policy,
  },
) {
  const l = beginLife(m, now, zone);
  const elapsed = clamp((now - l.at) / hour, 0, 24);
  l.at = now;
  if (asleep) {
    l.metrics = metrics;
    l.signals = [];
    return;
  }
  const pressureBefore = [l.boredom, l.loneliness, l.socialLoad];
  const change =
    policy?.(m.id, "life", {
      hour: Math.floor(localDay(now, zone).minute / 60),
      atHome,
      active,
      awakeMinutes: minutes(now, l.awake),
      aloneMinutes: minutes(now, l.last.social ?? l.awake),
      elapsedMinutes: elapsed * 60,
    }) ?? {};
  l.boredom = clamp(
    l.boredom +
      elapsed * (active ? -16 : (change.boredomRate ?? 9)) * l.day.pace,
  );
  l.loneliness = clamp(l.loneliness + elapsed * (change.lonelinessRate ?? 4));
  l.socialLoad = clamp(l.socialLoad - elapsed * (change.recoveryRate ?? 12));
  l.curiosity = clamp(l.curiosity + elapsed * (active ? 1 : 5) * l.day.pace);
  const familiarity = l.visits.length
    ? (l.patterns.find((p) => p.title === l.visits[0].place)?.days.length ?? 0)
    : 0;
  const comfort = atHome
    ? 90
    : indoor
      ? 70
      : 55 +
        Math.min(20, familiarity * 5) -
        (["rain", "snow"].includes(weather) ? 18 : 0);
  l.comfort = clamp(
    l.comfort + (comfort - l.comfort) * Math.min(1, elapsed * 3),
  );
  const newSignal = Object.entries(metrics).some(([k, v]) =>
    [60, 85].some((t) => v >= t && (l.metrics[k] ?? 0) < t),
  );
  l.signals = signals;
  l.metrics = metrics;
  const current = localDay(now, zone).minute;
  const recorded = Object.values(l.habits).flat();
  l.patternPolicy = policy?.(m.id, "habits", {
    daysObserved: new Set(recorded.map((e) => e.day)).size,
    activities: recorded.length,
    hour: Math.floor(current / 60),
    atHome,
  });
  const timely = rhythms(l, current).map((r) => r.activity);
  const freshHabit = timely.some((v) => !l.nearHabit?.includes(v));
  l.nearHabit = timely;
  const significant = [l.boredom, l.loneliness, l.socialLoad].some(
    (v, i) => v >= 75 && pressureBefore[i] < 75,
  );
  const duePlan = l.plans.some((p) => p.revisit && p.revisit <= now);
  if (duePlan)
    for (const p of l.plans)
      if (p.revisit <= now) {
        p.due = true;
        delete p.revisit;
      }
  if (
    duePlan ||
    ((newSignal || significant || freshHabit) && now - (m.last ?? 0) >= minute)
  ) {
    m.due = Math.min(m.due, now);
  }
}

export function lifeView(m, now, zone) {
  const l = m.life;
  if (!l) return;
  const date = localDay(now, zone);
  return {
    firstToday: l.plannedDay !== date.day,
    justWoke: !!l.justWoke,
    awakeMinutes: l.asleepSince == null ? minutes(now, l.awake) : 0,
    sleepingMinutes: minutes(now, l.asleepSince),
    lastSleepMinutes:
      l.sleptMinutes == null ? undefined : Math.round(l.sleptMinutes),
    minutesHere: minutes(now, l.hereSince),
    minutesOut: minutes(now, l.outSince),
    minutesSinceMeal: minutes(now, l.last.food),
    minutesSinceDrink: minutes(now, l.last.water),
    minutesSinceWash: minutes(now, l.last.wash),
    feelings: {
      boredom: Math.round(l.boredom),
      loneliness: Math.round(l.loneliness),
      socialFatigue: Math.round(l.socialLoad),
      curiosity: Math.round(l.curiosity),
      comfort: Math.round(l.comfort),
    },
    senses: l.signals,
    needs: l.metrics,
    typicalAroundNow: rhythms(l, date.minute),
    recurring: l.patterns
      .filter((p) => p.days.length >= 2)
      .slice(0, 5)
      .map((p) => ({ name: p.title, days: p.days.length })),
    today: {
      date: l.day.day,
      walks: l.day.walks,
      conversations: l.day.conversations,
      events: l.day.highlights,
      intake: l.day.intake ?? [],
    },
    previousDay: l.yesterday && {
      date: l.yesterday.day,
      events: l.yesterday.highlights,
    },
    places: l.visits,
    recent: l.history.slice(0, 5).map((v) => ({
      title: v.title,
      offline: v.offline,
      when: localStamp(v.at, now, zone),
      minutesAgo: minutes(now, v.at),
    })),
    closed: l.closed?.slice(-4).map((p) => ({
      ...p,
      when: localStamp(p.at, now, zone),
    })),
    plans: l.plans.map(
      ({
        id,
        goal,
        state,
        priority,
        revisit,
        due,
        since,
        progress,
        nextStep,
      }) => ({
        progress,
        nextStep,
        id,
        goal,
        state,
        priority,
        minutesOpen: minutes(now, since),
        due,
        revisitMinutes: revisit ? minutes(revisit, now) : undefined,
      }),
    ),
    activity: activityView(m.activity, now),
    pausedActivity: activityView(m.pausedTask, now, true),
  };
}

export function revisePlans(m, action, now, zone, archive) {
  const l = beginLife(m, now, zone);
  l.plannedDay = l.day.day;
  l.justWoke = false;
  for (const p of l.plans) delete p.due;
  const changes = Array.isArray(action.plans) ? action.plans.slice(0, 6) : [];
  const goal = clean(action.goal);
  if (
    !changes.length &&
    !action.returningToRest &&
    goal &&
    action.next === "continue" &&
    !l.plans.some((p) => p.state === "active")
  )
    changes.push({ goal, state: "active" });
  if (!changes.length) return;
  const previous = new Map(l.plans.map((plan) => [plan.id, { ...plan }]));
  for (const update of changes) {
    if (!["active", "later", "paused", "done", "drop"].includes(update?.state))
      continue;
    const text = clean(update.goal);
    let plan = l.plans.find((t) =>
      update.id != null ? t.id === update.id : t.goal === text,
    );
    if (!plan) {
      if (!text || update.id != null || l.plans.length >= 8) continue;
      plan = { id: ++l.serial, goal: text, priority: "normal", since: now };
      l.plans.push(plan);
    }
    if (text) plan.goal = text;
    if (clean(update.progress)) plan.progress = clean(update.progress);
    if (typeof update.nextStep === "string")
      plan.nextStep = clean(update.nextStep);
    if (["done", "drop"].includes(update.state)) {
      const closed = {
        id: plan.id,
        goal: plan.goal,
        state: update.state,
        progress: plan.progress,
        nextStep: update.state === "done" ? clean(update.nextStep) : undefined,
        at: now,
      };
      l.closed = [...(l.closed ?? []), closed].slice(-4);
      archive?.(closed);
      l.plans.splice(l.plans.indexOf(plan), 1);
      continue;
    }
    if (update.state === "active")
      for (const p of l.plans) if (p.state === "active") p.state = "paused";
    plan.state = update.state;
    if (["high", "normal", "low"].includes(update.priority))
      plan.priority = update.priority;
    if (Number.isFinite(update.afterMinutes) && update.afterMinutes > 0)
      plan.revisit = now + clamp(update.afterMinutes, 1, 7 * 1440) * minute;
    else if (update.afterMinutes === 0) delete plan.revisit;
  }
  for (const plan of l.plans) {
    const before = previous.get(plan.id);
    if (
      !before ||
      ["goal", "state", "progress", "nextStep", "priority", "revisit"].some(
        (k) => before[k] !== plan[k],
      )
    )
      archive?.(plan);
  }
}

export function nextDecision(m, action, now, period, policy) {
  const l = m.life;
  const fallback = policy?.(m.id, "schedule", {
    active: !!m.activity,
    plans: l.plans.length,
    period,
    pressure: Math.max(l.boredom, l.loneliness, l.socialLoad),
    hourlyPace: l.day.pace,
  })?.minutes;
  const pace = Number.isFinite(action.reconsiderMinutes)
    ? action.reconsiderMinutes
    : (fallback ??
      (m.activity
        ? 60
        : l.plans.some((p) => p.state === "active")
          ? 3
          : 10 / l.day.pace));
  const due = now + Math.max(period * 1000, clamp(pace, 1 / 60, 120) * minute);
  return Math.min(
    due,
    m.activity?.end ?? m.activity?.reviewAt ?? Infinity,
    ...l.plans.map((p) => p.revisit ?? Infinity),
  );
}
