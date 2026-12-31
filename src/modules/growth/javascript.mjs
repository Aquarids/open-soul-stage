import { emptyModels } from "../models/availability.mjs";
import { isPolicy, policies, validatePolicy } from "./capabilities.mjs";
import { getQuickJS } from "quickjs-emscripten";
const engine = await getQuickJS();
const fail = (code, index = 0) => {
  throw Object.assign(Error(code), { index });
};
const finite = (n, l, h) => Number.isFinite(n) && n >= l && n <= h;
export const codeContract =
  '通过工具提交 {"edits":[{"find":"待替换的唯一原文","replace":"替换代码"}]}。find 必须精确匹配且唯一，依次执行。程序是严格模式 JavaScript 函数体，参数 input，直接 return 一个 JSON 对象。禁止依赖网络、文件、模块、宿主、时钟、随机数。只能用纯计算。不给 Markdown。';
export function patchSource(source, edits) {
  if (!Array.isArray(edits) || !edits.length || edits.length > 12)
    fail("patch_count");
  for (const e of edits) {
    if (
      typeof e?.find !== "string" ||
      !e.find ||
      typeof e.replace !== "string" ||
      e.replace.length > 6000
    )
      fail("patch_format");
    const index = source.indexOf(e.find);
    if (index < 0 || index !== source.lastIndexOf(e.find))
      fail("anchor_not_unique");
    source =
      source.slice(0, index) + e.replace + source.slice(index + e.find.length);
  }
  if (!source.trim() || source.length > 6000) fail("source_size");
  return source;
}
export function runCode(kind, body, input) {
  if (typeof body !== "string" || body.length > 6000) fail("source_size");
  const encoded = JSON.stringify(input);
  if (
    encoded.length >
    (kind === "extension" ? 180000 : kind === "initialization" ? 100000 : 16000)
  )
    fail("input_size");
  const vm = engine.newContext();
  try {
    const rt = vm.runtime;
    rt.setMemoryLimit(4 * 1024 * 1024);
    rt.setMaxStackSize(128 * 1024);
    const started = performance.now();
    let ticks = 0,
      interrupted = false;
    rt.setInterruptHandler(
      () => (interrupted = ++ticks > 120 || performance.now() - started > 100),
    );
    const code =
      '"use strict";globalThis.Date=undefined;Math.random=undefined;JSON.stringify((function(input){\n' +
      body +
      "\n})(" +
      encoded +
      "))";
    const output = vm.evalCode(code, "extension.js");
    if (output.error) {
      output.error.dispose();
      fail(interrupted ? "guest_timeout" : "guest_error");
    }
    let raw;
    try {
      if (vm.typeof(output.value) !== "string") fail("non_json");
      raw = vm.getString(output.value);
    } finally {
      output.value.dispose();
    }
    if (
      raw.length >
      (kind === "extension" ? 110000 : kind === "initialization" ? 18000 : 3000)
    )
      fail("output_size");
    const value = JSON.parse(raw);
    if (!value || Object.getPrototypeOf(value) !== Object.prototype)
      fail("output_shape");
    if (kind === "extension") return value;
    if (kind === "narrative") {
      for (const [field, options] of [
        ["order", input.candidates],
        ["places", input.places],
      ])
        if (
          Array.isArray(value[field]) &&
          value[field].some((k) => !options.some((v) => v.id === k))
        )
          fail("unknown_beat");
    }
    if (isPolicy(kind)) return validatePolicy(kind, value);
    if (kind === "placement") {
      const { src, x, y, height, mount } = value;
      if (
        !Array.isArray(src) ||
        src.length !== 4 ||
        !src.every((n) => finite(n, 0, 1)) ||
        src[2] <= src[0] ||
        src[3] <= src[1] ||
        !finite(x, 0, 1) ||
        !finite(y, 0, 1) ||
        !finite(height, 0.002, 1) ||
        !["floor", "wall", "ceiling"].includes(mount)
      )
        fail("invalid_geometry");
      return { src, x, y, height, mount };
    }
    if (kind === "world") {
      const bounds = {
        wind: [0, 3],
        mist: [0, 1],
        overcast: [0, 1],
        intensity: [0, 2],
        drift: [-3, 3],
      };
      for (const [k, v] of Object.entries(value))
        if (!Object.hasOwn(bounds, k) || !finite(v, ...bounds[k]))
          fail("world_range");
      return value;
    }
    const key = kind === "skill" ? "answer" : "hint";
    if (
      Object.keys(value).some((k) => k !== key) ||
      (value[key] != null &&
        (typeof value[key] !== "string" || value[key].length > 340))
    )
      fail("invalid_output");
    return value;
  } finally {
    vm.dispose();
  }
}
export function validateCode(kind, steps, sample, context) {
  if (
    (!isPolicy(kind) &&
      !["skill", "world", "thought", "placement"].includes(kind)) ||
    steps.length !== 1 ||
    steps[0]?.op !== "js"
  )
    fail("invalid_module");
  const body = steps[0].body;
  const cases =
    kind === "placement"
      ? ["floor", "wall", "ceiling"].map((mount, i) => ({
          box: [0.3, 0.2, 0.54, 0.6],
          ink: [0.28, 0.15, 0.55, 0.6],
          mount,
          motion: ["still", "glow", "glow"][i],
          name: "fixture",
          detail: "",
          floor: 0.69,
        }))
      : [
          {},
          { number: 0, temp: 0 },
          { number: 15, humidity: 60, windMs: 4, objects: 2 },
          { number: -1, temp: -10, indoor: 1 },
        ];
  if (isPolicy(kind)) {
    const input = policies[kind][4];
    cases.splice(
      0,
      cases.length,
      input,
      ...[0, 1].map((n) =>
        Object.fromEntries(
          Object.entries(input).map(([k, v]) => [
            k,
            typeof v === "number" ? n : typeof v === "boolean" ? !!n : v,
          ]),
        ),
      ),
    );
  }
  if (kind === "rest")
    cases.push({
      ...policies.rest[4],
      phase: "organize",
      pending: 62,
      attempts: 3,
      offline: true,
      batch: 24,
    });
  if (kind === "initialization") {
    const example = policies.initialization[4];
    const answers = Object.fromEntries(
      [...example.fields, "background"].map((k) => [k, ""]),
    );
    cases.splice(
      0,
      cases.length,
      ...["interview", "followups", "avatar", "voice", "confirm"].flatMap(
        (phase) => [
          { ...example, phase, answers },
          {
            ...example,
            phase,
            answers: {
              ...answers,
              "identity.age": "22 岁",
              "identity.name": "小雨",
              "life.interests": "摄影",
            },
            dynamic: [{ title: "爱好", answer: "散步" }],
          },
        ],
      ),
    );
  }
  if (kind === "initialization")
    cases.push(
      ...cases.map((input) => ({
        ...input,
        models: Object.fromEntries(
          Object.entries(emptyModels).map(([key, v]) => [
            key,
            { ...v, available: true, configured: true },
          ]),
        ),
      })),
    );
  if (kind === "narrative")
    cases.push({
      ...policies.narrative[4],
      mode: "auto",
      candidates: [],
      recent: [],
    });
  if (kind === "production")
    cases.splice(0, cases.length, policies.production[4]);
  if (sample) cases.push(sample);
  for (const example of cases) {
    const c = { models: emptyModels, general: {}, ...example, ...context };
    const result = runCode(kind, body, c);
    if (kind === "placement" && c.mount && result.mount !== c.mount)
      fail("mount_regression");
    if (JSON.stringify(result) !== JSON.stringify(runCode(kind, body, c)))
      fail("unstable_result");
  }
  return steps;
}
