export function timeContext(history, event, clock, rest) {
  const now = clock?.now ?? Date.now();
  let zone = clock?.zone ?? event.timeZone ?? "UTC";
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    zone = "UTC";
    fmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "short",
    });
  }
  const stamp = (at) => fmt.format(new Date(at));
  const fresh = new Set(event.freshIds ?? []);
  const user = history.findLast((row) => row.role === "user" && row.created_at);
  const previous = history.findLast(
    (row) => row.created_at && !fresh.has(row.id),
  );
  const elapsed = previous
    ? Math.max(0, Math.floor((now - previous.created_at) / 60000))
    : null;
  const wake = rest?.until > 0 && rest.until <= now ? rest.until : 0;
  const awakeMinutes = wake ? Math.floor((now - wake) / 60000) : null;
  const afterRest = (row) =>
    !wake || fresh.has(row.id) || row.id > rest.boundary;
  const current = history.filter(afterRest);
  const newDay =
    !!previous &&
    stamp(previous.created_at).slice(0, 10) !== stamp(now).slice(0, 10);
  const newSession = !!wake && (!previous || !afterRest(previous));
  const longGap = elapsed !== null && elapsed >= 120;
  const separated = newSession || longGap;
  const rows = current.map((row) => {
    if (!row.created_at || fresh.has(row.id)) return row;
    return {
      ...row,
      content: "【历史 " + stamp(row.created_at) + "】" + row.content,
    };
  });
  const timeline = {
    zone,
    now: stamp(now),
    lastConversation: previous ? stamp(previous.created_at) : undefined,
    elapsedMinutes: elapsed,
    lastUserAt: user ? stamp(user.created_at) : undefined,
    userSilentMinutes: user
      ? Math.max(0, Math.floor((now - user.created_at) / 60000))
      : null,
    newDay,
    newSession,
    longGap,
    wokeAt: wake ? stamp(wake) : undefined,
    awakeMinutes,
    sleptMinutes:
      wake && rest.start
        ? Math.max(0, Math.round((wake - rest.start) / 60000))
        : undefined,
    source: event.scene?.fresh
      ? "user"
      : event.scene?.due?.length
        ? "reminder"
        : event.scene?.wardrobe?.length
          ? "wardrobe"
          : event.scene?.continuous
            ? "continuous"
            : event.scene?.autonomous
              ? "idle"
              : event.live
                ? "continuation"
                : "user",
  };
  return { rows, timeline, separated, afterRest };
}
export const timeRule =
  "timeline 是按你当地时区计算的真实时间线。看清现在的日期、时段、距离上次谈话过了多久和最近的醒来时间。newSession 表示睡前那次交谈已结束，你已经睡过并醒来。longGap 表示间隔很久。过去的晚安、困意、约定、请求和旧动作都不是现在的指令。不要重演昨天的道别或把昨夜当成此刻。刚醒时从新的一段生活开始；没有人说话时无需刻意打招呼。不同日期的相对时间以原话时间为准。";

export function staleBedtime(turn, scene, here) {
  if (!scene?.autonomous || scene.fresh || scene.due?.length) return false;
  const { awakeMinutes, newSession, longGap } = here.timeline;
  const protectedWake = awakeMinutes != null && awakeMinutes < 30;
  if (
    !protectedWake &&
    !(
      (newSession || longGap) &&
      ["清晨", "上午", "中午", "下午"].includes(here.period)
    )
  )
    return false;
  if (
    turn.goal?.kind === "sleep" ||
    turn.skills.some((s) => s.name === "sleep")
  )
    return true;
  const speech = [
    turn.skills.find((s) => s.name === "speak")?.text,
    ...turn.followups,
  ]
    .filter(Boolean)
    .join(" ");
  return /晚安|别熬太晚|我(?:先|再|也|去|要|想|这就)*(?:睡(?:觉|啦|了|一会)|躺一会)|睡觉去|困死了/.test(
    speech,
  );
}
