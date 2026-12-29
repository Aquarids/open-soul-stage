import { daylight } from "./daylight.mjs";
export function layers(view, indoor, windows) {
  const point = (p) =>
    Array.isArray(p) &&
    p.length === 2 &&
    p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
  const sky = Array.isArray(view.sky)
    ? view.sky
        .filter(
          (b) =>
            Array.isArray(b) &&
            b.length === 4 &&
            point(b.slice(0, 2)) &&
            point(b.slice(2)) &&
            b[2] > b[0] &&
            b[3] > b[1] &&
            (!indoor ||
              windows.some(
                ([l, t, r, d]) =>
                  b[0] >= l && b[1] >= t && b[2] <= r && b[3] <= d,
              )),
        )
        .slice(0, 8)
    : [];
  const water =
    !indoor &&
    Array.isArray(view.water) &&
    view.water.length >= 3 &&
    view.water.length <= 32 &&
    view.water.every(point)
      ? view.water
      : [];
  const trees =
    !indoor && Array.isArray(view.trees)
      ? view.trees.filter(point).slice(0, 10)
      : [];
  return { sky, water, trees };
}
export function nature(place, weather, clock, full = false) {
  const now = new Date(clock.now),
    zone = clock.zone;
  const month = Number(
    new Intl.DateTimeFormat("en", { timeZone: zone, month: "numeric" }).format(
      now,
    ),
  );
  const southern = place.hemisphere
    ? place.hemisphere === "south"
    : /^(Australia\/|Pacific\/(Auckland|Chatham|Fiji|Apia|Tongatapu)|America\/(Argentina|Santiago|Sao_Paulo|Montevideo)|Africa\/(Johannesburg|Windhoek|Harare)|Antarctica\/)/.test(
        zone,
      );
  const season = ["winter", "spring", "summer", "autumn"][
    (Math.floor(month / 3) + (southern ? 2 : 0)) % 4
  ];
  const phase = full
    ? 0.5
    : ((((clock.now - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 / 29.530588853) %
        1) +
        1) %
      1;
  const lit = (1 - Math.cos(2 * Math.PI * phase)) / 2;
  const night = daylight(now, zone).day < 0.32;
  const moonVisible =
    !!place.layers?.sky?.length &&
    night &&
    lit > 0.025 &&
    ["clear", "cloudy"].includes(weather);
  const wind =
    (weather === "rain" ? 1.35 : 0.65) *
    (0.82 + 0.3 * Math.sin(clock.now / 180000));
  return { season, phase, lit, moonVisible, wind };
}
