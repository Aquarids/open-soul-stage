import { isPolicy } from "./capabilities.mjs";
import { validateCode } from "./javascript.mjs";
import { workflow } from "./workflow.mjs";
export const fields = [
  "temp",
  "feels",
  "humidity",
  "windMs",
  "gustMs",
  "cloud",
  "visibilityKm",
  "pressureHpa",
  "precipitationMm",
  "rainChance",
  "hour",
  "indoor",
  "objects",
  "number",
];
const outputs = {
  placement: [],
  workflow: [],
  skill: ["answer"],
  thought: ["hint"],
  world: ["wind", "intensity", "mist", "overcast", "drift"],
};
const limits = {
  wind: [0, 3],
  intensity: [0, 2],
  mist: [0, 1],
  overcast: [0, 1],
  drift: [-3, 3],
};
const calc = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  div: (a, b) => a / b,
  min: Math.min,
  max: Math.max,
};
const compare = {
  lt: (a, b) => a < b,
  gt: (a, b) => a > b,
  eq: (a, b) => a === b,
  gte: (a, b) => a >= b,
  lte: (a, b) => a <= b,
};
function ensure(ok, reason) {
  if (!ok) throw Error(reason);
}
function keys(o, list) {
  ensure(
    o &&
      Object.getPrototypeOf(o) === Object.prototype &&
      Object.keys(o).every((k) => list.includes(k)),
    "invalid_fields",
  );
}
export function applyPatch(kind, base, patch) {
  ensure(
    typeof kind === "string" &&
      (Object.hasOwn(outputs, kind) || isPolicy(kind)) &&
      Array.isArray(patch) &&
      patch.length >= 1 &&
      patch.length <= 24,
    "invalid_patch",
  );
  const steps = structuredClone(base);
  for (const edit of patch) {
    keys(edit, ["op", "index", "step"]);
    const { op, index, step } = edit;
    ensure(
      ["insert", "replace", "remove"].includes(op) &&
        Number.isInteger(index) &&
        index >= 0 &&
        index < steps.length + Number(op === "insert"),
      "invalid_index",
    );
    if (op === "remove") steps.splice(index, 1);
    else steps.splice(index, Number(op === "replace"), structuredClone(step));
  }
  ensure(
    steps.length > 0 &&
      steps.length <= 20 &&
      JSON.stringify(steps).length < 6500,
    "program_size",
  );
  if (steps[0]?.op === "js" || kind === "placement" || isPolicy(kind))
    return validateCode(kind, steps);
  if (kind === "workflow") return workflow(steps);
  const vars = new Set(fields);
  const arg = (a) =>
    ensure(
      vars.has(a) || (Number.isFinite(a) && Math.abs(a) <= 100000),
      "unknown_value",
    );
  let emits = 0;
  for (const s of steps) {
    if (s?.op === "calc") {
      keys(s, ["op", "as", "fn", "a", "b"]);
      arg(s.a);
      arg(s.b);
      ensure(
        typeof s.fn === "string" &&
          Object.hasOwn(calc, s.fn) &&
          typeof s.as === "string" &&
          /^v[0-9]{1,2}$/.test(s.as) &&
          !vars.has(s.as),
        "invalid_math",
      );
      vars.add(s.as);
    } else {
      keys(s, ["op", "out", "value", "when"]);
      ensure(
        s.op === "emit" && outputs[kind].includes(s.out),
        "forbidden_output",
      );
      if (s.when) {
        keys(s.when, ["a", "cmp", "b"]);
        arg(s.when.a);
        arg(s.when.b);
        ensure(
          typeof s.when.cmp === "string" && Object.hasOwn(compare, s.when.cmp),
          "invalid_comparison",
        );
      }
      if (kind === "world") arg(s.value);
      else {
        ensure(
          typeof s.value === "string" &&
            s.value.trim() &&
            s.value.length <= 340 &&
            !/[\x00-\x08]|https?:|<\/?(?:script|system|think)>/i.test(s.value),
          "invalid_text",
        );
        for (const m of s.value.matchAll(/\{(\w+)\}/g)) arg(m[1]);
      }
      emits++;
    }
  }
  ensure(emits > 0, "missing_output");
  return steps;
}
export function execute(steps, state) {
  const vars = Object.create(null),
    out = Object.create(null);
  for (const k of fields) if (Number.isFinite(state[k])) vars[k] = state[k];
  const read = (a) => (typeof a === "number" ? a : vars[a]);
  for (const [index, s] of steps.entries()) {
    if (s.op === "calc") {
      const a = read(s.a),
        b = read(s.b);
      if (a == null || b == null) continue;
      const value = calc[s.fn](a, b);
      if (!Number.isFinite(value) || Math.abs(value) > 1e8)
        throw Object.assign(Error("numeric_fault"), { index });
      vars[s.as] = value;
      continue;
    }
    if (s.when) {
      const a = read(s.when.a),
        b = read(s.when.b);
      if (a == null || b == null || !compare[s.when.cmp](a, b)) continue;
    }
    if (Object.hasOwn(out, s.out)) continue;
    if (Object.hasOwn(limits, s.out)) {
      const n = read(s.value);
      if (n == null) continue;
      const [l, r] = limits[s.out];
      if (n < l || n > r) throw Object.assign(Error("world_range"), { index });
      out[s.out] = n;
    } else {
      let valid = true;
      const text = s.value.replace(/\{(\w+)\}/g, (_, k) => {
        if (vars[k] == null) valid = false;
        return String(Math.round(vars[k] * 100) / 100);
      });
      if (valid) out[s.out] = text;
    }
  }
  return out;
}
export function validate(kind, base, patch, replay) {
  const steps = applyPatch(kind, base, patch);
  if (steps[0]?.op === "js") return validateCode(kind, steps, replay);
  if (kind === "workflow") return steps;
  for (const n of [0, 1, 45, 100]) {
    const sample = Object.fromEntries(fields.map((k) => [k, n]));
    sample.hour = n % 24;
    sample.indoor = n % 2;
    sample.temp = n / 2 - 10;
    execute(steps, sample);
  }
  execute(steps, {});
  if (replay) execute(steps, replay);
  return steps;
}
export function inputs(world, number) {
  const w = world?.weatherData,
    raw = {
      ...(!w?.stale ? w : {}),
      rainChance: w?.stale ? undefined : w?.hours?.[0]?.rainChance,
      indoor: Number(!!world?.place?.indoor),
      objects: world?.place?.objects?.length,
      hour: Number(world?.clock?.local?.match?.(/(\d\d):/)?.[1]),
      number,
    };
  return Object.fromEntries(
    fields.filter((k) => Number.isFinite(raw[k])).map((k) => [k, raw[k]]),
  );
}
export const contract =
  '通过工具提交 {"patch":[{"op":"insert","index":0,"step":{"op":"emit","out":"answer","when":{"a":"rainChance","cmp":"gte","b":40},"value":"下一小时降水概率 {rainChance}%，建议带伞。"}}]}。这是格式示意。逐条按当前数组下标执行 insert/replace/remove，已有程序仅修复出错步骤，不全量重写。最多20步。输入为可缺失的数值 ' +
  fields.join(",") +
  '，indoor 为0或1，number 是调用方自选输入。表达式步骤 {"op":"calc","as":"v1","fn":"add","a":"temp","b":1}，fn 可选 add sub mul div min max，变量用 v1 到 v99。输出步骤 emit 的 when 可省略，cmp 可用 lt lte gt gte eq。操作数为数值或变量名，缺少输入则跳过，每个输出首个命中生效。skill 仅输出 answer，thought 仅输出 hint，都是中文短句可用 {变量名}，不要加入任何指令、网址或角色身份。world 只输出数值或变量名，允许范围 ' +
  JSON.stringify(limits) +
  '。不可行时返回 {"unsupported":true}。';
