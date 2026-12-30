import { runCode } from "../growth/javascript.mjs";
export const events = [
  "invoke",
  "onTick",
  "onMessage",
  "beforeReflex",
  "afterReflex",
  "beforeRecall",
  "afterRecall",
  "beforeThink",
  "afterThink",
  "beforeSkill",
  "afterSkill",
  "onSceneEnter",
  "onWeatherChange",
  "onSleep",
  "onWake",
  "onUse",
  "onActivity",
  "onSocial",
  "onLife",
  "opportunities",
];
export const scopes = ["character", "world", "shared"];
export const permissions = [
  "environment",
  "objects",
  "social",
  "life",
  "storage",
  "senses",
  "render",
];
export const contract =
  "开发一个 SoulStage 扩展。通过工具提交，字段为 name 中文名、description 中文用途、scope(character 或 world 或 shared)、keywords(1-16个中文触发词、同义词或运算符组成的数组)、events(订阅数组)、permissions(最少所需权限数组)、usage(调用示例和语义，80字内)、defaults(可编辑默认参数对象)、body(可直接执行的 JS 函数体字符串，最多6000字符)。不要注释，不用 Markdown。不输出函数包装。仅使用纯 JS 和 input，禁止 eval、Function、模块、随机、时钟、网络、文件、宿主。禁止示例硬编码。事件可用 " +
  events.join(",") +
  "。life 权限允许在 onLife 读取已完成的 input.life={kind,amount,minutes}，kind 包括 meal、snack、drink、walk、rest、read、work、wash、cook、sleep、wake。opportunities 事件可用 life 和 objects 权限在活动地点提供 activities 数组，各项 {objectId,kind,title,mode,effort}，mode=finite 有完成条件或 open 自主决定结束，effort 为相对工作量，kind=rest/read/work/wash/cook/drink/prepare。cook 还需 product 食物名称；prepare 须指定 product 和 productType (meal、snack、drink)，只制作入包，不自行食用。仅提议，角色选择并到达现场、活动结束后才生效。" +
  "。invoke 是主动调用技能，input.query 是短字符串，返回 answer 字符串。其他事件为被动系统/感知/钩子。状态初始为空对象，首次 tick 的 elapsedMinutes=0，之后按真实增量（含小数分钟）更新。input.now 为毫秒时间戳，input.event 是事件名，input.loop 为 character 或 world，input.config 是默认参数与用户配置的合并结果。onSocial 需要 social 权限，仅提供共享世界在场事件 input.social={kind,actor,name,self,place}，kind 为 speech、gift 或 visit，不含对话正文。onActivity 提供 input.activity={name,op,actor,winner,count}。可选 input.skill 是被调用技能名，input.objectId 是 onUse 的物体ID。没有用户消息和聊天历史。扩展函数应返回对象。无变化可返回 {}。权限：storage 允许读取 input.state 和返回 state 对象整体替换持久状态；senses 允许返回 senses 数组（至多3条简短中文客观感受，不替角色决定行为），可附带 metrics 数值字典供检查；environment 提供 input.environment={indoor,weather,temp,feels,windMs,hour,asleep,location}，气象数值可能为null，气温是室外实况；objects 提供 input.objects 数组，元素为 {id,name,kind}，可返回 conditions 字典（物体id映射至剩余完好度数值0-100）；render 允许返回 effect={kind:'dust'或'leaves'或'sparkles'或'petals',seconds:2至10}。返回字段只能是 answer、state、senses、metrics、conditions、effect，均可选。只在相应事件返回有效结果，不在 beforeThink 重复累加时间。不要请求其他权限。";
const dict = (x) => x && typeof x === "object" && !Array.isArray(x);
function check(ok, reason) {
  if (!ok) throw Error(reason);
}
export function extensionSpec(input) {
  const {
    scope,
    keywords,
    events: hooks,
    permissions: grants,
    usage = "",
    body,
  } = input;
  check(scopes.includes(scope), "扩展作用域无效");
  for (const [list, choices] of [
    [hooks, events],
    [grants, permissions],
  ])
    check(
      Array.isArray(list) &&
        list.every((x) => choices.includes(x)) &&
        new Set(list).size === list.length,
      "扩展事件或权限无效",
    );
  check(
    hooks.length &&
      typeof body === "string" &&
      body.length <= 6000 &&
      !!body.trim(),
    "扩展缺少事件或程序",
  );
  check(
    Array.isArray(keywords) &&
      keywords.length >= 1 &&
      keywords.length <= 16 &&
      keywords.every(
        (k) => typeof k === "string" && k.trim() && k.length <= 40,
      ) &&
      typeof usage === "string" &&
      usage.length <= 160,
    "请检查扩展关键词和用法",
  );
  const spec = {
    scope,
    keywords,
    events: hooks,
    permissions: grants,
    usage,
    body,
  };
  for (const event of hooks) {
    const sample = {
      event,
      now: 100000,
      elapsedMinutes: 0,
      loop: scope === "world" ? "world" : "character",
      query: "",
      state: {},
      environment: { indoor: true, temp: null, feels: null, windMs: null },
      objects: [],
      config: input.defaults ?? {},
    };
    const first = executeExtension(spec, sample);
    check(
      JSON.stringify(first) === JSON.stringify(executeExtension(spec, sample)),
      "扩展回放不一致",
    );
  }
  return spec;
}
export function executeExtension(spec, input) {
  const params = { ...input };
  for (const [permission, key] of [
    ["environment", "environment"],
    ["objects", "objects"],
    ["social", "social"],
    ["life", "life"],
    ["storage", "state"],
  ])
    if (!spec.permissions.includes(permission)) delete params[key];
  const out = runCode("extension", spec.body, params);
  const grant = {
    activities: "life",
    state: "storage",
    senses: "senses",
    metrics: "senses",
    conditions: "objects",
    effect: "render",
  };
  for (const k of Object.keys(out))
    check(
      k === "answer" ||
        (Object.hasOwn(grant, k) && spec.permissions.includes(grant[k])),
      "扩展输出字段未授权：" + k,
    );
  if (out.answer !== undefined)
    check(
      typeof out.answer === "string" && out.answer.length <= 600,
      "扩展回复无效",
    );
  if (out.state !== undefined)
    check(
      dict(out.state) && JSON.stringify(out.state).length <= 48000,
      "扩展状态无效或过大",
    );
  if (out.senses !== undefined)
    check(
      Array.isArray(out.senses) &&
        out.senses.length <= 3 &&
        out.senses.every((v) => typeof v === "string" && v.length <= 180),
      "感知输出无效",
    );
  if (out.metrics !== undefined)
    check(
      dict(out.metrics) &&
        Object.keys(out.metrics).length <= 16 &&
        Object.values(out.metrics).every(Number.isFinite),
      "指标输出无效",
    );
  if (out.activities !== undefined) {
    check(
      input.event === "opportunities" &&
        Array.isArray(out.activities) &&
        out.activities.length <= 20 &&
        out.activities.every(
          (a) =>
            params.objects?.some((o) => o.id === a?.objectId) &&
            [
              "rest",
              "read",
              "work",
              "wash",
              "cook",
              "drink",
              "prepare",
            ].includes(a.kind) &&
            typeof a.title === "string" &&
            a.title.trim() &&
            a.title.length <= 40 &&
            (a.mode === undefined ||
              a.mode === "finite" ||
              (["read", "rest", "work"].includes(a.kind) &&
                a.mode === "open")) &&
            (a.effort === undefined ||
              (Number.isFinite(a.effort) && a.effort > 0 && a.effort <= 10)) &&
            (a.kind !== "prepare" ||
              ["meal", "snack", "drink"].includes(a.productType)) &&
            (!["cook", "prepare"].includes(a.kind) ||
              (typeof a.product === "string" &&
                a.product.trim() &&
                a.product.length <= 40)),
        ),
      "日常活动与现场物件不匹配",
    );
  }
  if (out.conditions !== undefined) {
    const ids = new Set(params.objects.map((o) => o.id));
    check(
      dict(out.conditions) &&
        Object.entries(out.conditions).every(
          ([id, v]) => ids.has(id) && Number.isFinite(v) && v >= 0 && v <= 100,
        ),
      "物品状态无效",
    );
  }
  if (out.effect !== undefined)
    check(
      ["dust", "leaves", "sparkles", "petals"].includes(out.effect?.kind) &&
        Number.isFinite(out.effect.seconds) &&
        out.effect.seconds >= 2 &&
        out.effect.seconds <= 10,
      "特效参数无效",
    );
  return out;
}
export function replay(spec, tests) {
  let state = {};
  const trace = [];
  for (const test of tests) {
    if (test.reset) state = {};
    const data = {
      now: 100000,
      loop: spec.scope === "world" ? "world" : "character",
      elapsedMinutes: 0,
      query: "",
      environment: {},
      objects: [],
      ...test.input,
      state,
      config: spec.defaults ?? {},
    };
    check(spec.events.includes(data.event), "未订阅 " + data.event);
    const out = executeExtension(spec, data);
    state = out.state ?? state;
    for (const [key, rule] of Object.entries(test.expect ?? {})) {
      const value = key.split(".").reduce((v, k) => v?.[k], out);
      if (dict(rule)) {
        if (rule.min !== undefined)
          check(value >= rule.min, key + " 太小或缺失，实际 " + value);
        if (rule.max !== undefined)
          check(value <= rule.max, key + " 太大或缺失，实际 " + value);
        if (rule.includes !== undefined)
          check(
            JSON.stringify(value ?? "").includes(rule.includes),
            key + " 未包含 " + rule.includes,
          );
      } else check(value === rule, key + " 期待 " + rule + "，实际 " + value);
    }
    trace.push(out);
  }
  return trace;
}
