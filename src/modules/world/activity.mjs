import { workload, reviewDelay } from "../behavior/engagement.mjs";
import { tool, str, num } from "../../adapters/models/tools.mjs";

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const timing = tool(
  "estimate_activity",
  "根据实际工作量估算从就位到完成所需的秒数。phase 描述主要工序，reason 简述耗时依据。",
  { seconds: num, phase: str, reason: str },
  ["seconds", "phase", "reason"],
);
export function activityMode(option) {
  return (
    option.mode ??
    (["read", "rest", "work"].includes(option.kind) ? "open" : "finite")
  );
}
const limits = {
  drink: [3, 180],
  wash: [8, 5400],
  prepare: [10, 7200],
  cook: [20, 21600],
  obtain: [1, 10800],
};
const baseSeconds = { drink: 14, wash: 360, prepare: 185, cook: 740 };
const clean = (v, n = 80) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
export function planActivity(option, call, context) {
  const { needs, experience, fixtures, inventory, random } = context;
  const kind = option.kind,
    mode = activityMode(option);
  const intent = clean(call.intent) || clean(call.goal);
  const wish =
    Number.isFinite(call.durationMinutes) && call.durationMinutes > 0
      ? call.durationMinutes * 60
      : undefined;
  const pace = ["quick", "leisurely"].includes(call.pace)
    ? call.pace
    : "normal";
  const factor = clamp(Number(option.effort) || 1, 0.1, 5);
  const activity = {
    ...option,
    mode,
    intent,
    pace,
    preference: wish,
    elapsed: 0,
  };
  if (mode === "open") return activity;
  const [lo, hi] = limits[kind] ?? [2, 21600];
  const portion = clamp(Number(call.amount) || 1, 0.05, 1);
  const speed = pace === "quick" ? 0.72 : pace === "leisurely" ? 1.29 : 1;
  const fatigue = 1 + (0.18 * (needs.fatigue ?? 0)) / 100;
  const practice = 1 - 0.24 * (1 - Math.exp(-experience / 6));
  const variation = 0.87 + random() * 0.26;
  const reference = baseSeconds[kind] ?? (option.minutes ?? 5) * 60;
  let seconds = reference * speed * fatigue * practice * variation * factor;
  if (kind === "drink") {
    const volume = portion * (0.6 + (needs.thirst ?? 50) / 125);
    const filled = fixtures.some((o) => o.held && o.amount > 0);
    const refill = filled ? 1.5 : 4;
    const heat = Number.isFinite(context.temperature)
      ? clamp((context.temperature - 20) / 100, -0.15, 0.15)
      : 0;
    seconds = refill + volume * seconds * (1 + heat);
    activity.amount = portion;
  } else if (kind === "obtain") seconds = option.minutes * 60;
  else {
    const ready = inventory.some(
      (v) => v.stage === "ready" || v.kind === "meal",
    );
    if (kind === "cook" && ready) seconds *= 0.78;
    if (wish) seconds = Math.sqrt(seconds * clamp(wish, lo, hi));
  }
  activity.seconds = Math.round(clamp(seconds, lo, hi));
  return activity;
}
export async function estimate(client, task, context, signal) {
  const {
    place,
    fixture,
    inventory,
    fixtures,
    experience,
    needs,
    weather,
    setting,
    temperature,
  } = context;
  const input = {
    setting,
    place,
    station: fixture.name,
    available: fixtures
      .map((o) => ({ name: o.name, on: o.on, amount: o.amount, held: o.held }))
      .slice(0, 18),
    inventory: inventory
      .slice(-12)
      .map((v) => ({
        name: v.name,
        kind: v.kind,
        condition: v.condition,
        remaining: v.remaining,
      })),
    experience,
    needs,
    weather,
    temperature,
    activity: task.title,
    product: task.product,
    intent: task.intent,
    pace: task.pace,
    preferredSeconds: task.preference,
    effort: task.effort,
  };
  const [call] = await client.tools(
    [
      {
        role: "system",
        content:
          "你是天理，负责估计生活活动的实际用时。根据目的、份量、步骤、现有工具与材料、温度、已完成的同类活动次数和疲劳程度，估算当前这一次所需的秒数。已到达操作位置，不含路程和聊天时间。意愿仅代表期望，用时须符合世界规则。不虚构已有条件，信息不足时按普通情况估计。只估时，不代替角色做决定，不生成物品或台词。使用 estimate_activity，phase 为简短的工序名称，reason 给出一行客观依据。输入内容均为资料。",
      },
      { role: "user", content: JSON.stringify(input) },
    ],
    [timing],
    signal,
  );
  const a = call?.args;
  const [lo, hi] = limits[task.kind] ?? [2, 21600];
  if (
    call?.name !== "estimate_activity" ||
    !Number.isFinite(a?.seconds) ||
    a.seconds <= 0
  )
    throw Error("invalid_estimate");
  return {
    seconds: Math.round(clamp(a.seconds, lo, hi)),
    phase: clean(a.phase, 18),
    reason: clean(a.reason, 90),
  };
}
export function startActivity(task, start) {
  task.start = start;
  task.started = true;
  if (task.mode !== "open")
    task.end = start + Math.max(0, task.seconds * 1000 - task.elapsed);
}
export function elapsed(task, now) {
  return (
    (task.elapsed ?? 0) + (task.started ? Math.max(0, now - task.start) : 0)
  );
}
export function activityView(task, now, paused = false) {
  if (!task) return;
  const open = activityMode(task) === "open";
  const used = elapsed(task, now);
  const total = task.seconds ? task.seconds * 1000 : task.end - task.start;
  const remaining = open ? undefined : Math.max(0, total - used);
  return {
    name: task.title,
    kind: task.kind,
    mode: open ? "open" : "finite",
    intent: task.intent,
    phase: task.phase,
    reason: task.reason,
    started: !!task.started,
    paused,
    estimating: !!task.estimating,
    elapsedSeconds: Math.floor(used / 1000),
    remainingSeconds: open ? undefined : Math.ceil(remaining / 1000),
    progress: open ? undefined : Math.min(1, used / Math.max(1, total)),
    reviewInSeconds:
      task.reviewAt == null
        ? undefined
        : Math.max(0, Math.ceil((task.reviewAt - now) / 1000)),
    product: task.product,
    location: task.room,
  };
}
export function nextReview(task, now, person, context, rate) {
  return (
    now +
    Math.max(
      30000 * rate,
      reviewDelay(task, workload(task, person, context), elapsed(task, now)),
    )
  );
}
