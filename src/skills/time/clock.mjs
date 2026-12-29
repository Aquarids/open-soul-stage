export function currentTime(timeZone, now = new Date()) {
  const utc = now.toISOString();
  try {
    const formatter = new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      dateStyle: "full",
      timeStyle: "long",
    });
    return {
      utc,
      local: formatter.format(now),
      timeZone: formatter.resolvedOptions().timeZone,
    };
  } catch {
    return { utc };
  }
}
