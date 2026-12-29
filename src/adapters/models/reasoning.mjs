import { protocolOf } from "./protocol.mjs";
export const efforts = ["low", "medium", "high", "xhigh", "max"];
export const formats = ["auto", "openai", "deepseek", "toggle", "combined"];
export function resolveFormat({ provider, url, reasoningFormat = "auto" }) {
  if (reasoningFormat !== "auto") return reasoningFormat;
  if (provider === "deepseek" || provider === "openai") return provider;
  if (provider === "compatible" && url && URL.canParse(url)) {
    const host = new URL(url).hostname;
    if (host === "api.deepseek.com") return "deepseek";
    if (host === "api.openai.com") return "openai";
  }
  return "toggle";
}
export function reasoningParams(config) {
  const { thinking, effort = "medium" } = config;
  if (thinking == null) return {};
  if (protocolOf(config) === "responses")
    return { reasoning: { effort: thinking ? effort : "none" } };
  const format = resolveFormat(config);
  if (format === "openai")
    return { reasoning_effort: thinking ? effort : "none" };
  if (format === "deepseek") {
    const body = { thinking: { type: thinking ? "enabled" : "disabled" } };
    if (thinking)
      body.reasoning_effort =
        { medium: "high", xhigh: "high" }[effort] ?? effort;
    return body;
  }
  const body = { enable_thinking: thinking };
  if (thinking && format === "combined") body.reasoning_effort = effort;
  return body;
}
