export async function generate(ctx, request) {
  const compose = ctx.music?.();
  if (!compose) {
    ctx.events.push({
      type: "system",
      content: "请先在「灵魂」中配置配乐与歌声模型。",
    });
    return;
  }
  try {
    return await compose(request, ctx.signal);
  } catch (e) {
    ctx.signal.throwIfAborted();
    ctx.events.push({
      type: "system",
      content:
        "音乐生成失败" +
        (e.status ? "（HTTP " + e.status + "）" : "") +
        "，请检查模型权限和额度。",
    });
  }
}
