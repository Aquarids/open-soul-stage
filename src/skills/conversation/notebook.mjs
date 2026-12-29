export const noteSkill = {
  description:
    '记事本 notebook 仅用于有明确时间和重要原因的约定、用户明确要求的定时提醒、错过会有后果的事项。普通闲聊、日常待机、过一会儿随便说点什么都不要记。格式 {"name":"notebook","operation":"add","task":"到点要做什么","minutes":5,"important":true,"reason":"为什么不能错过"}。秒级倒计时用整数 seconds 代替 minutes，最短 1 秒。只能在 scene.due 收到对应事项后说时间到了。绝对时间先确认当前时间和时区，用含时区的 ISO 8601 字段 at 代替 minutes。scene.reminderReceipts 是历史登记结果，失败、已触发和已取消的提醒都不能自行重新登记。仅以 scene.notebook 为当前待办，取消用 operation=cancel 和 id。到期时 scene.due 是内部事件，先处理任务，不重复安排，不把备忘当作用户刚说的话。',
  run(ctx, call) {
    const book = ctx.notebook;
    const notify = (content) => ctx.events.push({ type: "system", content });
    if (!book) return notify("记事本暂时不可用。");
    if (call.operation === "cancel") {
      notify(
        typeof call.id === "string" && book.cancel(ctx.owner, call.id)
          ? "已取消这条提醒。"
          : "没有找到待执行的提醒。",
      );
    } else if (call.operation === "add" && !ctx.processingReminder) {
      const row = book.add(ctx.owner, call, ctx.timeZone);
      if (!row) return notify("这次没有记下，请确认重要事项和未来的提醒时间。");
      const when = new Date(row.due).toLocaleString("zh-CN", {
        timeZone: row.zone || "UTC",
        hour12: false,
      });
      notify("已记下 · " + when + " · " + row.task);
    } else return notify("没有新增提醒。");
    ctx.notesChanged = true;
  },
};

export function directReminder(text) {
  const m =
    /^(?:请|麻烦你|帮我|请你)?\s*([0-9]{1,7}|[一二两三四五六七八九十]{1,3})\s*(秒钟?|分钟|小时)(?:以|之)?后[，,\s]*(?:再)?提醒我[：:，,\s]*(.{1,280})$/u.exec(
      text.trim(),
    );
  if (
    !m ||
    /[?？]|如果|要是|不用提醒|别提醒|取消提醒|(?:秒|分钟|小时)后.*提醒/.test(
      m[3],
    )
  )
    return;
  const digit = (c) => "零一二三四五六七八九".indexOf(c === "两" ? "二" : c);
  const parts = m[1].split("十");
  const n =
    Number(m[1]) ||
    (parts.length === 1
      ? digit(m[1])
      : parts.length === 2 && parts.every((s) => s.length <= 1)
        ? (parts[0] ? digit(parts[0]) : 1) * 10 +
          (parts[1] ? digit(parts[1]) : 0)
        : 0);
  const seconds = n * (m[2] === "小时" ? 3600 : m[2] === "分钟" ? 60 : 1);
  const task = m[3]
    .replace(/[，,。！!\s]*(?:不到.{1,9}不要提前.*|别提前.*|不要提前.*)$/u, "")
    .trim();
  if (n > 0 && task)
    return {
      operation: "add",
      important: true,
      reason: "用户明确要求定时提醒",
      task,
      seconds,
    };
}
