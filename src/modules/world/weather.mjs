import {
  cityName,
  searchCities,
  forecast,
} from "../../adapters/weather/open-meteo.mjs";
const minute = 60000;
export function weatherStation(db, { now = Date.now, fetcher = fetch } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS geo_cities(id INTEGER PRIMARY KEY, place TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS city_weather(city_id INTEGER PRIMARY KEY REFERENCES geo_cities(id),reading TEXT NOT NULL,checked INTEGER NOT NULL);`);
  const read = db.prepare("SELECT * FROM city_weather WHERE city_id=?");
  const record = db.prepare("SELECT place FROM geo_cities WHERE id=?");
  function place(id) {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const row = record.get(id);
    return row ? JSON.parse(row.place) : null;
  }
  async function search(input) {
    const name = cityName(input);
    const known = db
      .prepare(
        "SELECT place FROM geo_cities WHERE json_extract(place,'$.name')=? COLLATE NOCASE LIMIT 15",
      )
      .all(name)
      .map((r) => JSON.parse(r.place));
    let found;
    try {
      found = await searchCities(name, fetcher, AbortSignal.timeout(7500));
    } catch (error) {
      if (known.length) return known;
      throw error;
    }
    const insert = db.prepare("INSERT OR IGNORE INTO geo_cities VALUES(?,?)");
    for (const p of found) insert.run(p.id, JSON.stringify(p));
    return [
      ...new Map(
        [...known, ...found.map((p) => place(p.id))].map((p) => [p.id, p]),
      ).values(),
    ];
  }
  const pending = new Map(),
    retry = new Map();
  function peek(city) {
    const row = read.get(city);
    const data = row && JSON.parse(row.reading);
    const expired =
      !row ||
      !Object.hasOwn(data, "windDeg") ||
      now() - row.checked >= 15 * minute ||
      now() - data.observed > 35 * minute;
    const due = retry.get(city) ?? 0;
    return {
      data:
        data && now() - data.observed < 3 * 3600000
          ? { ...data, stale: expired }
          : null,
      due: expired && now() >= due,
      delay: expired
        ? Math.max(2000, due - now())
        : Math.max(2000, row.checked + 15 * minute - now()),
    };
  }
  async function query(input) {
    const city = input,
      location = place(city);
    if (!location) throw RangeError("未知城市 ID");
    const cached = peek(city);
    if (!cached.due) {
      if (!cached.data) throw Error("暂时无法获取天气");
      return cached.data;
    }
    if (pending.has(city)) return pending.get(city);
    const task = (async () => {
      try {
        const data = await forecast(
          location,
          fetcher,
          AbortSignal.timeout(7500),
        );
        if (
          data.observed > now() + 5 * minute ||
          now() - data.observed > 35 * minute
        )
          throw Error("天气数据已过期");
        db.prepare("INSERT OR REPLACE INTO city_weather VALUES(?,?,?)").run(
          city,
          JSON.stringify(data),
          now(),
        );
        retry.delete(city);
        return { ...data, stale: false };
      } catch (e) {
        retry.set(city, now() + 5 * minute);
        if (cached.data) return cached.data;
        throw e;
      } finally {
        pending.delete(city);
      }
    })();
    pending.set(city, task);
    return task;
  }
  function follow(city) {
    const result = peek(city);
    if (result.due) void query(city).catch(() => {});
    return result;
  }
  return { follow, query, place, search };
}
