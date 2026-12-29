import { questions } from "./questions.mjs";
export function defaultPlan(input) {
  const m = input.models;
  return {
    steps: [...input.fields, "@followups", "background"],
    titles: {},
    followups: m.soul.available ? 7 : 0,
    topic: "日常生活",
    documents: m.management.available,
    avatar:
      m.management.available && m.image.available && m.vision.available
        ? "generate"
        : "import",
    appearance: "",
    voice: m.speech.available ? "preview" : "text",
    bedroom: m.image.available && m.vision.available,
    views: m.image.available && m.vision.available && m.sight.available,
    room: "home",
    idle: "auto",
  };
}
export const defaultSource = defaultPlan
  .toString()
  .split("{")
  .slice(1)
  .join("{")
  .slice(0, -1)
  .trim();
const keys = questions.slice(0, -1).map((q) => q.key);
export const initializationSpec = [
  "角色创建",
  "角色设定与初始化",
  "执行可更新的初始化程序。根据回答增删问题、插入步骤、改变分支和首次入场方式。",
  {
    followups: [0, 7],
    topic: ["日常生活", "兴趣与习惯", "关系与经历", "情绪与表达"],
    documents: [true, false],
    avatar: ["generate", "import"],
    voice: ["preview", "text"],
    bedroom: [true, false],
    views: [true, false],
    room: ["home", "bedroom", "kitchen", "bathroom"],
    idle: ["auto", "wander", "distant", "stretch", "sway", "rest", "still"],
  },
  {
    fields: keys,
    phase: "interview",
    hasBackground: false,
    answers: {},
    dynamic: [],
  },
];
const byKey = new Map(questions.map((q) => [q.key, q]));
const text = (s, n) => typeof s === "string" && s.trim() && s.length <= n;
export function compileSteps(steps) {
  if (!Array.isArray(steps) || steps.length > 40) throw Error("invalid_steps");
  const fixed = [],
    seen = new Set();
  let followupAt = -1;
  for (const step of steps) {
    const key = typeof step === "string" ? step : step?.key;
    if (typeof key !== "string" || seen.has(key)) throw Error("duplicate_step");
    seen.add(key);
    if (key === "@followups") {
      if (!fixed.length) throw Error("missing_context");
      followupAt = fixed.length;
      continue;
    }
    if (byKey.has(key) && typeof step === "string") {
      fixed.push(byKey.get(key));
      continue;
    }
    if (
      !/^custom\.[a-z][a-z0-9_-]{0,39}$/.test(key) ||
      !["ask", "notice"].includes(step.kind) ||
      !text(step.title, 240)
    )
      throw Error("invalid_custom_step");
    const {
      kind,
      title,
      options = [],
      label = title,
      placeholder = "",
      multi = false,
    } = step;
    if (
      !Array.isArray(options) ||
      options.length > 12 ||
      options.some((v) => !text(v, 80)) ||
      new Set(options).size !== options.length ||
      !text(label, 240) ||
      typeof placeholder !== "string" ||
      placeholder.length > 120 ||
      typeof multi !== "boolean"
    )
      throw Error("invalid_step_options");
    fixed.push({
      key,
      kind,
      title,
      label,
      options: kind === "ask" ? options : [],
      multi,
      placeholder,
    });
  }
  if (!seen.has("identity.age") || !seen.has("identity.name"))
    throw Error("missing_identity");
  return { fixed, followupAt };
}
export function validateSetup(value) {
  if (Object.hasOwn(value, "steps")) compileSteps(value.steps);
  for (const key of ["titles", "appearance"])
    if (Object.hasOwn(value, key)) {
      const field = value[key];
      if (
        key === "titles" &&
        (!field ||
          Array.isArray(field) ||
          typeof field !== "object" ||
          Object.entries(field).some(
            ([k, v]) => !byKey.has(k) || !text(v, 120),
          ))
      )
        throw Error("invalid_question");
      if (
        key === "appearance" &&
        (typeof field !== "string" || field.length > 240)
      )
        throw Error("invalid_appearance");
    }
  if (value.followups !== undefined && !Number.isInteger(value.followups))
    throw Error("invalid_followups");
}
export function answerMap(profile) {
  const answers = {};
  for (const { key } of questions) {
    const [group, field] = key.split(".");
    answers[key] = field
      ? (profile[group]?.[field] ?? "")
      : (profile.background ?? "");
  }
  for (const [key, item] of Object.entries(profile.extraAnswers ?? {}))
    answers[key] = item.answer;
  return answers;
}
export function initialization(growth, availability) {
  return (phase = "interview", profile = {}) => {
    const models = availability();
    const input = {
      fields: keys,
      phase,
      hasBackground: !!profile.background,
      answers: answerMap(profile),
      dynamic: (profile.dynamicAnswers ?? []).map(({ title, answer }) => ({
        title,
        answer,
      })),
    };
    const base = defaultPlan({ ...input, models });
    const patch = growth.policy(
      profile.id ?? "initialization",
      "initialization",
      input,
    );
    const plan = { ...base, ...patch };
    const { fixed, followupAt } = compileSteps(plan.steps);
    return {
      fixed: fixed.map((field) => ({
        ...field,
        title: plan.titles[field.key] ?? field.title,
      })),
      followupAt,
      reactive: !!growth.initializationActive?.(),
      followups: followupAt < 0 ? 0 : Math.min(base.followups, plan.followups),
      topic: plan.topic,
      documents: base.documents && plan.documents,
      avatar: base.avatar === "import" ? "import" : plan.avatar,
      appearance: plan.appearance,
      voice: base.voice === "text" ? "text" : plan.voice,
      bedroom: base.bedroom && plan.bedroom,
      views: base.views && plan.views,
      room: plan.room,
      idle: plan.idle,
    };
  };
}
export function completeSetup(profile, plan) {
  const answers = answerMap(profile);
  return (
    plan.fixed.every(
      (q) =>
        q.kind === "notice" || q.key === "background" || answers[q.key]?.trim(),
    ) &&
    Object.entries(profile.extraAnswers ?? {}).every(([key, item]) =>
      plan.fixed.some(
        (q) => q.key === key && q.kind === "ask" && q.title === item.title,
      ),
    )
  );
}
