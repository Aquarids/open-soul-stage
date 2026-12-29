export function modelFailure(error) {
  const status = Number(error?.status) || undefined;
  const category = [
    "auth",
    "model",
    "quota",
    "parameter",
    "no_upstream",
    "refusal",
    "length",
    "empty",
    "context",
  ].includes(error?.reason)
    ? error.reason
    : undefined;
  const reason =
    category ??
    (status
      ? "http_" + status
      : error?.name === "TimeoutError"
        ? "timeout"
        : error instanceof SyntaxError
          ? "invalid_response"
          : error?.message === "empty response"
            ? "empty"
            : error?.message === "incomplete response"
              ? "incomplete"
              : error?.cause?.code && /^E[A-Z_]+$/.test(error.cause.code)
                ? error.cause.code
                : "upstream");
  const permanent =
    ["auth", "model", "quota", "parameter", "refusal"].includes(reason) ||
    (status >= 400 &&
      status < 500 &&
      ![408, 409, 425, 429].includes(status) &&
      reason !== "context");
  return { reason, status, retry: !permanent, retryAfter: error?.retryAfter };
}
export function retryDelay(issue, attempt) {
  return Math.max(
    Math.min(2147483000, issue.retryAfter || 0),
    Math.min(60000, 1000 * 2 ** Math.min(attempt - 1, 6)),
  );
}
export function recoveryPrompt(issue) {
  if (issue.skill === "daily_life")
    return (
      "上一步生活行动未完成，原因：" +
      issue.reason +
      "。先看实际位置和 daily.current，正在进行的就等待；需要出门可选 daily.sources 的完整 op，或先 travel。不要重复无效动作或声称已经拿到物品。"
    );
  if (issue.skill === "activity")
    return "刚才的互动没有执行。重新查看 here.activity，轮到你才选择空位，暂停或已结束就等对方。不要声称落子成功，也不要虚构棋盘消失、棋子掉落或重新开局。";
  if (issue.skill === "change_outfit")
    return "穿着仍以当前现场为准。若还想换，按衣橱名称核对目标后再行动。不要解释操作失败或编造衣柜、衣物出了什么事，可以自然聊别的或安静等待。";
  if (issue.skill)
    return (
      "上一步未完成：" +
      JSON.stringify(issue) +
      "。以最新现场为准，保留成功部分，核对可用物件和 uid，换参数或方法继续；不要重复已经说过的话或做过的事。确实不具备条件或自己不愿继续时，明确选择 decline、later 或 wait，别声称成功。"
    );
  return "上次决策未执行。重新看眼前情况，保留已成功部分，继续处理未完成的事，或按自己的意愿停下。请调用工具，一次做一件事。";
}
