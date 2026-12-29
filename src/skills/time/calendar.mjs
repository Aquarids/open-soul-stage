import lunar from "lunar-javascript";
const { Solar } = lunar;
const pad = (n) => String(n).padStart(2, "0");
const dayMs = 86400000;
const annual = (s) => {
  const m = /^(\d{1,2})(?:月|-|\/)(\d{1,2})[日号]?$/.exec(s ?? "");
  if (!m) return;
  const key = pad(m[1]) + "-" + pad(m[2]);
  if (validDate("2000-" + key)) return key;
};
function validDate(s) {
  if (typeof s !== "string" || !/^(19|20|21)\d\d-\d\d-\d\d$/.test(s))
    return false;
  const date = new Date(s + "T12:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === s;
}
function civil(zone, ms) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(ms);
  const get = (type) => parts.find((p) => p.type === type).value;
  return get("year") + "-" + get("month") + "-" + get("day");
}
function regional(zone, date) {
  if (!["Pacific/Auckland", "Pacific/Chatham"].includes(zone)) return [];
  const name = {
    "02-06": "怀唐伊日",
    "04-25": "澳新军团日",
    "12-26": "节礼日（Boxing Day）",
  }[date.slice(5)];
  return name ? [name] : [];
}
export function calendarDay(date, zone) {
  if (!validDate(date)) throw RangeError("日期无效");
  const sun = Solar.fromYmd(...date.split("-").map(Number)),
    moon = sun.getLunar();
  const term = moon.getJieQi() || null;
  return {
    date,
    weekday: "星期" + sun.getWeekInChinese(),
    lunar: moon.getMonthInChinese() + "月" + moon.getDayInChinese(),
    term,
    festivals: [
      ...new Set([
        ...regional(zone, date),
        ...sun.getFestivals(),
        ...moon.getFestivals(),
        ...(term === "清明" ? ["清明节"] : []),
      ]),
    ],
  };
}
export const calendarQuestion = (text) =>
  /(?:今天|明天|昨天|后天|大后天|星期|几月几|日历|生日|纪念日|节气|过节|什么节|什么日子|几号|农历)/.test(
    text ?? "",
  );
export function calendarService(store, world, { now = Date.now } = {}) {
  const db = store.db;
  db.exec(`CREATE TABLE IF NOT EXISTS calendar_dates(
 owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 label TEXT NOT NULL,kind TEXT NOT NULL,md TEXT NOT NULL,PRIMARY KEY(owner,label));`);
  const list = (owner) =>
    db
      .prepare(
        "SELECT label,kind,md FROM calendar_dates WHERE owner=? ORDER BY md,label",
      )
      .all(owner);
  function save(owner, label, kind, raw) {
    const md = annual(raw);
    if (
      !md ||
      typeof label !== "string" ||
      !label.trim() ||
      label.length > 42 ||
      !["birthday", "anniversary"].includes(kind)
    )
      throw RangeError("日期或名称无效");
    db.prepare("INSERT OR REPLACE INTO calendar_dates VALUES(?,?,?,?)").run(
      owner,
      label.trim(),
      kind,
      md,
    );
  }
  function read(owner, opts = {}) {
    const profile = JSON.parse(store.read(owner));
    const clock = world?.snapshot(owner)?.clock;
    const zone = clock?.zone ?? opts.zone ?? "UTC",
      instant = clock?.now ?? now();
    const today = civil(zone, instant);
    const offset = opts.offset ?? 0;
    if (!Number.isInteger(offset) || Math.abs(offset) > 3660)
      throw RangeError("日期范围无效");
    const date =
      opts.date ??
      new Date(Date.parse(today + "T12:00:00Z") + offset * dayMs)
        .toISOString()
        .slice(0, 10);
    const info = calendarDay(date, zone);
    const userZone = clock?.userZone ?? zone;
    const userToday = civil(userZone, instant);
    const dates = list(owner);
    const birthday = annual(profile.identity?.birthday);
    if (birthday)
      dates.unshift({
        label: profile.identity.name + "的生日",
        kind: "birthday",
        md: birthday,
        role: true,
      });
    const special = dates.filter(
      (d) =>
        d.md ===
        (d.label === "用户生日" && date === today ? userToday : date).slice(5),
    );
    const userBirthday = dates.find((d) => d.label === "用户生日");
    const userBirthdayToday = userBirthday?.md === userToday.slice(5);
    return {
      ...info,
      zone,
      today,
      userZone,
      userToday,
      userBirthdayToday,
      special,
      ...(opts.list ? { dates } : {}),
      ...(zone !== userZone && today !== userToday
        ? { userDay: calendarDay(userToday, userZone) }
        : {}),
    };
  }
  function record(owner, message) {
    const text = message.trim().replace(/[。！!]+$/, "");
    const birthday =
      /^(?:请)?(?:记住|记一下|记得)?[，,\s]*(?:我(?:的)?生日(?:是|在|定在)?\s*(\d{1,2}月\d{1,2}[日号]?)|(今天)是我(?:的)?生日|我今天过生日)$/.exec(
        text,
      );
    const anniversary =
      /^(?:请)?(?:记住|记一下)?[，,\s]*(?:每年)?(\d{1,2}月\d{1,2}[日号]?)是([^，,。？?]{1,30}纪念日)$/.exec(
        text,
      );
    if (birthday) {
      const md = birthday[1] ?? read(owner).userToday.slice(5);
      if (!annual(md)) return;
      const prior = list(owner).find((d) => d.label === "用户生日");
      if (prior && prior.md !== annual(md)) return;
      save(owner, "用户生日", "birthday", md);
      return "用户生日";
    }
    if (anniversary && annual(anniversary[1])) {
      save(owner, anniversary[2], "anniversary", anniversary[1]);
      return anniversary[2];
    }
  }
  return {
    read,
    save,
    record,
    list,
    remove: (owner, label) =>
      db
        .prepare("DELETE FROM calendar_dates WHERE owner=? AND label=?")
        .run(owner, label).changes > 0,
  };
}
export const calendarSkill = {
  lookup: true,
  description:
    '查日历用 {"name":"calendar","offset":0}，offset=-1、1、2 分别是昨天、明天、后天，也可传 date 为 YYYY-MM-DD。问生日或纪念日时 list:true 查已登记日期。先看当前日期、节气、节日和特别日子，按你的性格回应，别编造。用户生日先看 userBirthdayToday，角色生日按角色当地日期。',
  run(ctx, call) {
    try {
      return (
        ctx.calendar?.read(ctx.owner, {
          date: call.date,
          offset: call.offset,
          list: call.list === true,
          zone: ctx.timeZone,
        }) ?? { error: "日历不可用" }
      );
    } catch {
      return { error: "日期无效，请提供具体年月日" };
    }
  },
};
