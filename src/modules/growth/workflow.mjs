import { expand } from "../workshop/context.mjs";
import { videoSource } from "../../adapters/video/sources.mjs";
export const workflowContract =
  'workflow 是由已授权工具组成的可执行技能。通过工具提交，如 {"patch":[{"op":"insert","index":0,"step":{"op":"clock"}},{"op":"insert","index":1,"step":{"op":"return","focus":"根据当地时间介绍时段"}}]}。支持 insert/replace/remove 和从 0 开始的 index。可用步骤 {"op":"search","query":"公开检索词，可含 {query} 代表调用时的公开关键词"}，{"op":"video","question":"要观察的问题"} 从检索来源中选受支持的公开视频，{"op":"weather"} 取得当前位置天气，{"op":"clock"} 取当地时间，最后一个步骤必须是 {"op":"return","focus":"向角色说明如何使用以上结果"}。每种最多一次，video 必须在 search 后。不能生成网络地址或凭据。无法满足时返回 {"unsupported":true}。';
export function publicTopic(s) {
  if (
    typeof s !== "string" ||
    s.trim().length < 2 ||
    s.length > 80 ||
    /[\r\n@]|https?:|bearer |sk-|\d{9}/i.test(s)
  )
    throw Error("请提供简短的公开学习主题");
  return s.trim();
}
export function workflow(steps, addon = false) {
  const allowed = {
      search: "query",
      video: "question",
      weather: null,
      clock: null,
      return: "focus",
    },
    seen = new Set();
  if (steps.length < 2 || steps.at(-1).op !== "return")
    throw Error("missing_return");
  for (const s of steps) {
    if (addon && s?.op === "llm") {
      if (
        seen.has("llm") ||
        !["management", "soul"].includes(s.model) ||
        typeof s.prompt !== "string" ||
        !s.prompt.trim() ||
        s.prompt.length > 4000 ||
        Object.keys(s).some((k) => !["op", "model", "prompt"].includes(k))
      )
        throw Error("请检查 llm 步骤的模型和提示词。");
      seen.add("llm");
      continue;
    }
    if (
      typeof s?.op !== "string" ||
      !Object.hasOwn(allowed, s.op) ||
      seen.has(s.op) ||
      (s.op === "video" && !seen.has("search"))
    )
      throw Error("unsupported_tool");
    const arg = allowed[s.op];
    if (Object.keys(s).some((k) => k !== "op" && k !== arg))
      throw Error("invalid_fields");
    if (arg) publicTopic(s[arg]);
    seen.add(s.op);
  }
  return steps;
}
export async function runWorkflow(steps, ctx, query, addon) {
  const data = {};
  for (const step of steps) {
    ctx.signal?.throwIfAborted();
    const render = (s) =>
      addon
        ? expand(s, {
            query: query ?? "",
            general: addon.general,
            models: addon.models,
            config: addon.config,
            data,
          })
        : s;
    if (step.op === "llm")
      data.llm = await addon.llm(step.model, render(step.prompt), ctx.signal);
    if (step.op === "clock")
      data.clock = ctx.world.snapshot(ctx.owner).clock?.local;
    if (step.op === "weather")
      data.weather = await ctx.world.queryWeather(ctx.owner);
    if (step.op === "search") {
      if (step.query.includes("{query}") && !query)
        return { error: "请提供公开关键词" };
      const text = publicTopic(
        addon
          ? render(step.query)
          : step.query.replaceAll("{query}", () => query ?? ""),
      );
      data.search = await ctx.search(text, ctx.signal);
    }
    if (step.op === "video") {
      const page = data.search?.sources
        ?.map((s) => videoSource(s.url))
        .find(Boolean);
      if (!page)
        return {
          error: "检索未找到可观看的公开页面，尚未观看。",
          sources: data.search?.sources,
        };
      data.video = await ctx.watchVideo(
        { page, start: 0 },
        render(step.question),
        ctx.signal,
      );
      if (!data.video?.observation)
        return { error: "未收到视频观察结果", sources: data.search.sources };
    }
    if (step.op === "return")
      return { data, focus: render(step.focus), sources: data.search?.sources };
  }
}
