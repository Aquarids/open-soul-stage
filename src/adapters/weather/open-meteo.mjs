export function cityName(value) {
  if (typeof value !== "string") throw RangeError("请输入城市名");
  const city = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .’'-]{1,47}$/u.test(city))
    throw RangeError("请输入城市名");
  return city;
}
export function condition(code) {
  if (code === 0) return ["clear", "晴"];
  if (code === 1) return ["clear", "晴间多云"];
  if (code === 2) return ["cloudy", "多云"];
  if (code === 3) return ["cloudy", "阴"];
  if ([45, 48].includes(code)) return ["cloudy", "雾"];
  if ([71, 73, 75, 77, 85, 86].includes(code))
    return ["snow", code >= 85 ? "阵雪" : "雪"];
  if ([95, 96, 99].includes(code)) return ["rain", "雷雨"];
  if ([51, 53, 55, 56, 57].includes(code)) return ["rain", "毛毛雨"];
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code))
    return ["rain", code >= 80 ? "阵雨" : code === 65 ? "大雨" : "雨"];
  throw Error("未知天气编码");
}
async function request(fetcher, url, signal) {
  const response = await fetcher(url, { signal, redirect: "error" });
  if (!response.ok) throw Error("天气服务不可用");
  return response.json();
}
export async function searchCities(city, fetcher, signal) {
  const name = city.replace(/^(.+省)/, "").replace(/市$/, "");
  const province = city.match(/^(.+?)省/)?.[1];
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.search = new URLSearchParams({ name, language: "zh", count: "15" });
  const data = await request(fetcher, url, signal);
  return (data.results ?? [])
    .filter(
      (r) =>
        Number.isSafeInteger(r.id) &&
        r.id > 0 &&
        r.feature_code?.startsWith("PPL") &&
        (!province || r.admin1?.replace(/省$/, "") === province) &&
        Number.isFinite(r.latitude) &&
        Number.isFinite(r.longitude) &&
        r.timezone &&
        r.name,
    )
    .map((r) => ({
      id: r.id,
      name: r.name,
      region: [r.country, r.admin1, r.admin2, r.name]
        .filter(Boolean)
        .join(" · "),
      zone: r.timezone,
      latitude: r.latitude,
      longitude: r.longitude,
    }));
}
const round = (v) => Math.round(v * 10) / 10;
export async function forecast(place, fetcher, signal) {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current:
      "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,relative_humidity_2m,cloud_cover,precipitation,surface_pressure,visibility",
    hourly:
      "temperature_2m,weather_code,precipitation_probability,wind_speed_10m",
    daily: "temperature_2m_min,temperature_2m_max",
    wind_speed_unit: "ms",
    timezone: "auto",
    forecast_days: "2",
    past_days: "1",
    timeformat: "unixtime",
  });
  const {
    current: c,
    hourly: h,
    daily: d,
  } = await request(fetcher, url, signal);
  if (!Number.isFinite(c?.time) || !Number.isFinite(c.temperature_2m))
    throw Error("缺少气温");
  const [kind, label] = condition(c.weather_code);
  const day = d?.time?.findLastIndex((t) => t <= c.time);
  const at = h?.time?.findLastIndex((t) => t <= c.time);
  const temp = (t) => {
    const i = h?.time?.findLastIndex((x) => x <= t);
    if (!(i >= 0)) return null;
    const a = h.temperature_2m[i],
      b = h.temperature_2m[i + 1];
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return round(a + ((b - a) * (t - h.time[i])) / 3600);
  };
  const past = temp(c.time - 3600);
  const finite = (n) => (Number.isFinite(n) ? n : null);
  const stamp = new Intl.DateTimeFormat("zh-CN", {
    timeZone: place.zone,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const hours = [];
  for (let j = 1; j <= 6 && at >= 0; j++) {
    const i = at + j;
    if (Number.isFinite(h.time[i]) && Number.isFinite(h.temperature_2m[i]))
      hours.push({
        time: stamp.format(h.time[i] * 1000),
        temp: h.temperature_2m[i],
        rainChance: finite(h.precipitation_probability?.[i]),
        windMs: finite(h.wind_speed_10m?.[i]),
        label: condition(h.weather_code[i])[1],
      });
  }
  return {
    cityId: place.id,
    city: place.name,
    region: place.region,
    zone: place.zone,
    observed: c.time * 1000,
    localTime: stamp.format(c.time * 1000),
    kind,
    label,
    temp: c.temperature_2m,
    feels: finite(c.apparent_temperature),
    windMs: finite(c.wind_speed_10m),
    windDeg: finite(c.wind_direction_10m),
    direction: Number.isFinite(c.wind_direction_10m)
      ? ["北", "东北", "东", "东南", "南", "西南", "西", "西北"][
          Math.round(c.wind_direction_10m / 45) % 8
        ]
      : null,
    gustMs: finite(c.wind_gusts_10m),
    humidity: finite(c.relative_humidity_2m),
    cloud: finite(c.cloud_cover),
    pressureHpa: finite(c.surface_pressure),
    visibilityKm: Number.isFinite(c.visibility)
      ? round(c.visibility / 1000)
      : null,
    precipitationMm: finite(c.precipitation),
    intervalMinutes: Number.isFinite(c.interval) ? c.interval / 60 : null,
    code: c.weather_code,
    change: past === null ? null : round(c.temperature_2m - past),
    low: finite(d?.temperature_2m_min?.[day]),
    high: finite(d?.temperature_2m_max?.[day]),
    hours,
    source: "Open-Meteo",
  };
}
