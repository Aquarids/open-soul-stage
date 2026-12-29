export function protocolOf(config) {
  if (config.protocol && config.protocol !== "auto") return config.protocol;
  const model = config.model?.trim() || "";
  if (
    ["openai", "compatible"].includes(config.provider) &&
    /^(?:openai\/)?(?:gpt-(?:[5-9]|[1-9]\d)(?:[.-]|$)|o[1-9](?:-|$)|codex(?:-|$))/i.test(
      model,
    )
  )
    return "responses";
  return "chat";
}
