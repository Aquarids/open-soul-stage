import { localDay } from "../behavior/life.mjs";

const dayMs = 86400000;
const ordinal = (start, day) =>
  new Date(Date.parse("2001-" + start) + (day - 1) * dayMs);
export function checkCalendar(calendar, days) {
  if (calendar === undefined) return true;
  const { start, weekday, breaks = [] } = calendar ?? {};
  return (
    /^\d\d-\d\d$/.test(start) &&
    Number.isFinite(Date.parse("2001-" + start)) &&
    ordinal(start, 1).toISOString().slice(5, 10) === start &&
    Number.isInteger(weekday) &&
    weekday >= 1 &&
    weekday <= 7 &&
    Array.isArray(breaks) &&
    breaks.length <= 24 &&
    breaks.every(
      (b) =>
        Number.isInteger(b?.from) &&
        Number.isInteger(b.through) &&
        b.from >= 1 &&
        b.from <= b.through &&
        b.through <= days &&
        typeof b.name === "string" &&
        b.name.trim() &&
        b.name.length <= 32,
    )
  );
}
export function chapterOf(script, day) {
  if (!script.calendar) return Math.ceil(day / (script.chapterDays ?? 1));
  const { start } = script.calendar;
  const current = ordinal(start, day);
  return (
    (current.getUTCFullYear() - 2001) * 12 +
    current.getUTCMonth() -
    Number(start.slice(0, 2)) +
    2
  );
}
export function storyDate(script, day) {
  if (!script.calendar) return "第 " + day + " 天";
  return ordinal(script.calendar.start, day).toISOString().slice(5, 10);
}
export function storyTime(s, now, zone) {
  const t = localDay(s.pausedAt ?? now, zone);
  const day = 1 + Math.round((Date.parse(t.day) - Date.parse(s.date)) / dayMs);
  const time = { ...t, date: t.day, day };
  const calendar = s.script?.calendar;
  if (calendar && day >= 1 && day <= s.script.days) {
    time.storyDate = storyDate(s.script, day);
    time.weekday = "周" + "一二三四五六日"[(calendar.weekday + day - 2) % 7];
    time.holiday = calendar.breaks?.find(
      (b) => day >= b.from && day <= b.through,
    )?.name;
  }
  return time;
}
export function eventSchedule(story) {
  const hm = (m) =>
    String(Math.floor(m / 60)).padStart(2, "0") +
    ":" +
    String(m % 60).padStart(2, "0");
  return story.beats
    .filter((b) => b.brief)
    .map((b) => ({
      id: b.id,
      chapter: chapterOf(story, b.day),
      title: b.title,
      room: b.room,
      brief: b.brief,
      when:
        storyDate(story, b.day) +
        (b.through && b.through !== b.day
          ? " 至 " + storyDate(story, b.through)
          : "") +
        " · " +
        hm(b.start) +
        "–" +
        hm(b.end),
    }));
}
