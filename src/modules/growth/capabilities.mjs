import { builtins } from "../runtimes/requirements.mjs";
import { initializationSpec, validateSetup } from "../initialization/plan.mjs";
import {
  productionSpec,
  productionValue,
  productionContract,
} from "./production.mjs";
import { narrativeSpec } from "./narrative.mjs";
export const policies = {
  live: [
    "思考与互动",
    "直播互动策略",
    "根据直播间热度、近期发言与观众支持调节注意力和接话意愿。发言权限、付费队列和时间窗口由平台约束。",
    {
      giftWeight: [0.1, 5],
      freshness: [0, 3],
      repeatPenalty: [0, 1],
      initiative: [0, 2],
    },
    { viewers: 28, paid: 2, windowSeconds: 5, recentTurns: 3 },
  ],
  narrative: narrativeSpec,
  npc: [
    "场景与环境",
    "NPC 出场与节奏",
    "按世界时钟、天气、道路和人流调节路人、车辆的出现频率与停留时长。无需为每个 NPC 调用模型。",
    { density: [0, 2], linger: [0.5, 2] },
    { hour: 16, weather: "clear", routes: 8, active: 1 },
  ],
  life: [
    "思考与互动",
    "生活感受",
    "按时段、独处时长和活动状态调整每小时的无聊感、孤独感增长与社交疲劳恢复。只改变感受，不指定行动。",
    { boredomRate: [0, 30], lonelinessRate: [0, 20], recoveryRate: [0, 40] },
    {
      hour: 18,
      atHome: false,
      active: false,
      awakeMinutes: 600,
      aloneMinutes: 32,
      elapsedMinutes: 1,
    },
  ],
  schedule: [
    "思考与互动",
    "自主意图与唤醒",
    "根据当前活动、意图数量和感受强度估计下次思考间隔（分钟）。优先采用角色自己选择的时间，新事件可提前唤起。",
    { minutes: [1 / 60, 120] },
    { active: false, plans: 2, period: 60, pressure: 38, hourlyPace: 1.05 },
  ],
  habits: [
    "记忆与睡眠",
    "个人作息与习惯",
    "根据角色积累的实际活动决定识别日常规律所需的不同天数和时间范围。只提供回忆线索，不能执行动作。",
    { days: [2, 10], windowMinutes: [15, 180] },
    { daysObserved: 5, activities: 12, hour: 20, atHome: true },
  ],
  production: productionSpec,
  activity: [
    "思考与互动",
    "互动注意力",
    "按回合、局数和情绪调整候选观察数量与对局节奏。只提供倾向，最终行动由角色决定。",
    { breadth: [2, 8], style: ["自然", "专注", "轻松", "教学", "挑战"] },
    {
      id: "demo.board",
      turn: 2,
      count: 14,
      wins: 2,
      losses: 1,
      draws: 0,
      energy: 0.2,
      tension: 0.1,
    },
  ],
  initialization: initializationSpec,
  idle: [
    "形象与行为",
    "自动待机",
    "结合时段、天气和可走范围安排待机动作。",
    { mode: ["auto", "wander", "distant", "stretch", "sway", "rest", "still"] },
    { indoor: true, weather: "rain", space: 0.4, hour: 18 },
  ],
  particles: [
    "场景与环境",
    "粒子特效",
    "按场景调节特效密度、速度和持续时间。",
    { density: [0.1, 1], speed: [0.15, 2], seconds: [2, 20] },
    { indoor: false, kind: "leaves", density: 0.5, speed: 1, seconds: 6 },
  ],
  reflex: [
    "思考与互动",
    "潜意识反应",
    "按情绪调整第一反应的强度、表情和手势。",
    {
      strength: [0, 1],
      gesture: ["none", "nod", "tilt", "recoil", "avert", "shake"],
      face: [
        "none",
        "smile",
        "blink",
        "wink",
        "squint",
        "happy",
        "angry",
        "sad",
        "laugh",
        "surprised",
      ],
    },
    { emotion: "warmth", strength: 0.5, gesture: "nod", face: "smile" },
  ],
  dialogue: [
    "思考与互动",
    "对话节奏",
    "结合新消息和情绪，在用户设置的上限内调整发言预算。",
    { lines: [1, 50] },
    { limit: 10, messages: 1, energy: 0.4, tension: 0.1 },
  ],
  bond: [
    "思考与互动",
    "关系变化",
    "按亲疏与情绪调节好感变化幅度，保留原方向和设置上限。",
    { magnitude: [0, 10] },
    { score: 30, delta: 2, limit: 3, tension: 0.2 },
  ],
  memory: [
    "记忆与睡眠",
    "记忆召回与图谱",
    "调整召回条数、图谱扩展范围、记忆强度与新近程度的权重。",
    { count: [1, 16], neighbors: [1, 12], strength: [0, 1], recency: [0, 5] },
    { automatic: true, terms: 3, count: 5 },
  ],
  cognition: [
    "记忆与睡眠",
    "认知疲劳",
    "根据本次清醒时长、经历数量、信息量、密集交谈、复杂活动和情绪计算负荷。可直接计算百分比 percent。达到 90% 必须做休息决策。",
    { percent: [0, 100] },
    {
      awakeMinutes: 630,
      events: 54,
      characters: 3980,
      recentSpeech: 9,
      actions: 12,
      stress: 0.2,
      baseline: 64,
    },
  ],
  rest: [
    "记忆与睡眠",
    "休息与记忆整理调度",
    "按当地时刻和疲劳安排休息。phase 为 rest 时选择建议分钟数，organize 时根据待整理条数、原批量 batch 与失败次数调整批量和重试间隔。每次入睡依次整理并反思。",
    { minutes: [15, 1440], batch: [8, 24], retrySeconds: [30, 3600] },
    {
      phase: "rest",
      hour: 14,
      percent: 93,
      awakeMinutes: 720,
      sleepMinutes: 480,
      pending: 26,
      attempts: 0,
      offline: false,
    },
  ],
  consolidation: [
    "记忆与睡眠",
    "睡眠整理与上下文",
    "调整整理批量及摘要后保留的最近原话数量。",
    { batch: [8, 24], recent: [4, 32] },
    { window: 100 },
  ],
  transition: [
    "场景与环境",
    "场景切换",
    "依据室内外和天气调整转场遮罩的渐隐与渐现时长。",
    { outMs: [100, 1200], inMs: [100, 1200] },
    { indoor: true, weather: "rain", objects: 4 },
  ],
  scene: [
    "场景与环境",
    "场景制作",
    "结合相邻环境调整可交互物件预算和布景重点。",
    {
      objects: [0, 999],
      focus: ["自然景观", "活动空间", "生活摆设", "光照氛围", "均衡"],
    },
    { limit: 10, fromIndoor: true, weather: "rain", prepareOnly: false },
  ],
  weather: [
    "场景与环境",
    "天气控制",
    "在场景允许的天气中选择下一种天气和持续分钟数，仅影响模拟天气。",
    { minutes: [3, 180], next: ["clear", "cloudy", "rain", "snow"] },
    {
      indoor: false,
      current: "cloudy",
      choices: ["rain", "clear"],
      minutes: 12,
    },
  ],
  walk: [
    "形象与行为",
    "步道行走",
    "根据方向、步行时长和天气调整步道移动速度。",
    { speed: [0.04, 0.18] },
    { seconds: 12, direction: "left", weather: "clear" },
  ],
  pose: [
    "形象与行为",
    "即兴动作",
    "按情绪调整姿势持续时间和关键帧节奏。",
    { duration: [1, 4], first: [0.18, 0.44], second: [0.55, 0.82] },
    { duration: 1.7, energy: 0.5, tension: 0.2 },
  ],
  repair: [
    "制作与恢复",
    "衣物与家具返修",
    "在用户设定的次数内调整衣物和家具的自动返修预算。",
    { attempts: [0, 10] },
    { type: "outfit", limit: 3 },
  ],
  recovery: [
    "制作与恢复",
    "消息循环恢复",
    "按失败次数调整重试间隔，保留服务端规定的等待时间。",
    { delayMs: [1000, 60000] },
    { attempt: 2, delayMs: 2000 },
  ],
};
export const isPolicy = (kind) =>
  typeof kind === "string" && Object.hasOwn(policies, kind);
export const policyMenu = Object.entries(policies)
  .filter(([k]) => k !== "production")
  .map(([key, [, label]]) => key + "=" + label)
  .join("，");
export function policyContract(kind) {
  if (kind === "production") return productionContract;
  if (kind === "narrative")
    return (
      "只可编排环境事件，输入示例 " +
      JSON.stringify(narrativeSpec[4]) +
      "。指定故事时返回 order 为候选 id 的有序子集，自主叙事时返回 places 为公共地点 id 的有序子集，空数组表示暂缓。可依据到场和在途人数、公开活动、时段、天气等条件筛选。delay 是30至720分钟的常规观察间隔。现场变化或新剧情节点可提前触发观察。NPC 出场由天理按需判断。不得指定智能体的行动、情绪或写入记忆。"
    );
  const [, name, description, bounds, sample] = policies[kind];
  return (
    (kind === "initialization"
      ? '可按 phase=interview、followups、avatar、voice、confirm 分支。你能直接修改初始化 JavaScript 源码。读取 input.answers[字段名] 和 input.dynamic 中的回答，用条件、循环和计算构建 steps 数组，按序执行。内置题使用 input.fields 中的字符串或 background，可删除、改序。保留 identity.age 和 identity.name。@followups 可移至任意非首位置或删除。新增问答用 {kind:"ask",key:"custom.hobby",title:"问题",options:["选项"],multi:false}，新增说明或计算结果展示用 {kind:"notice",key:"custom.intro",title:"内容"}。最多40步，key 不重复；使用稳定的英文小写标识。titles 为字段到问题文案的映射，appearance 为最多240字外貌建议。保留用户决定和模型可用性约束。'
      : "") +
    name +
    "。" +
    description +
    " input 示例 " +
    JSON.stringify(sample) +
    "。只返回对象，字段均可选，省略沿用默认值。数值为允许范围，字符串为枚举。" +
    JSON.stringify(bounds) +
    "。"
  );
}
export function validatePolicy(kind, value) {
  if (kind === "production") return productionValue(value);
  const bounds = policies[kind][3];
  if (kind === "initialization") validateSetup(value);
  for (const [key, v] of Object.entries(value)) {
    if (
      kind === "initialization" &&
      ["steps", "titles", "appearance"].includes(key)
    )
      continue;
    if (kind === "narrative" && ["order", "places"].includes(key)) {
      if (
        !Array.isArray(v) ||
        v.length > 64 ||
        !v.every((x) => typeof x === "string") ||
        new Set(v).size !== v.length
      )
        throw Error("叙事事件排序无效");
      continue;
    }
    if (!Object.hasOwn(bounds, key)) throw Error("unknown_policy_output");
    const allowed = bounds[key];
    if (
      typeof allowed[0] === "number"
        ? !Number.isFinite(v) || v < allowed[0] || v > allowed[1]
        : !allowed.includes(v)
    )
      throw Error("policy_range");
  }
  return value;
}
const original = [
  [
    "thought",
    "思考与互动",
    "主动思考",
    "在角色决策前提供与环境、时间相关的提醒。",
  ],
  [
    "world",
    "场景与环境",
    "天气与环境特效",
    "调节风力、雾气、云量、降水强度和飘移。",
  ],
  [
    "placement",
    "场景与环境",
    "场景物件定位",
    "通过空间检视与回放修正物件支撑、位置及比例。",
  ],
];
export function coreWorlds(kind) {
  if (kind === "npc") return ["3d"];
  return [
    "life",
    "live",
    "schedule",
    "narrative",
    "habits",
    "thought",
    "activity",
    "reflex",
    "dialogue",
    "bond",
    "memory",
    "consolidation",
    "cognition",
    "rest",
    "recovery",
    "skill",
    "workflow",
  ].includes(kind)
    ? ["2d", "3d"]
    : ["2d"];
}
export function capabilityList(versions) {
  return [
    ...original,
    ...Object.entries(policies).map(([kind, [group, name, description]]) => [
      kind,
      group,
      name,
      description,
    ]),
  ].map(([kind, group, name, description]) => ({
    kind,
    group,
    name,
    description,
    worlds: coreWorlds(kind),
    requires: builtins[kind] ?? {},
    active: versions
      .filter((v) => v.kind === kind && v.status === "active")
      .map((v) => v.title),
  }));
}
export function repairBudget(growth, owner, type, limit) {
  return Math.min(
    limit,
    Math.round(
      growth?.policy?.(owner, "repair", { type, limit })?.attempts ?? limit,
    ),
  );
}
