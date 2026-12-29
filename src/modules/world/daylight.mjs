export function daylight(date = new Date(), zone) {
  if (!Number.isFinite(date.getTime())) throw RangeError("Invalid date");
  let hour;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    hour =
      Number(parts.find((p) => p.type === "hour").value) +
      Number(parts.find((p) => p.type === "minute").value) / 60;
  } catch {
    if (zone === "UTC") throw RangeError("Invalid time");
    return daylight(date, "UTC");
  }
  const day = Math.max(0, Math.min(1, (6.9 - Math.abs(hour - 12.3)) / 2.3));
  const gold = Math.max(
    0,
    1 - Math.min(Math.abs(hour - 6.5), Math.abs(hour - 18)) / 1.6,
  );
  return {
    day,
    gold,
    phase:
      hour < 5
        ? "深夜"
        : hour < 7
          ? "清晨"
          : hour < 11
            ? "上午"
            : hour < 13
              ? "中午"
              : hour < 17
                ? "下午"
                : hour < 19.5
                  ? "傍晚"
                  : hour < 23
                    ? "晚上"
                    : "深夜",
  };
}

export function visibleAmbient(kind, weather, indoor, day) {
  if (!indoor && weather === "rain") return "none";
  if (kind === "fireflies" && day > 0.52) return "none";
  return kind ?? "none";
}
