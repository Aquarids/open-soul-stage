import { atmosphere, weatherMode } from "./atmosphere.mjs";
import { worldClock, validZone } from "./clock.mjs";
import { nature } from "./nature.mjs";

const skies = ["clear", "cloudy", "rain", "snow"];
const choices = [...skies, ...Object.keys(weatherMode)];
const outdoors = { indoor: false, layers: { sky: [[0, 0, 1, 1]] } };

export function worldEnvironment(
  db,
  worlds,
  station,
  { now: wall, random, growth, emitEvent },
) {
  const state = worlds.shared;
  const now = worlds.now ?? wall;
  const userCity = () =>
    db.prepare("SELECT city_id FROM user_position WHERE id=1").get()?.city_id;
  const city = () => state.cityId ?? userCity();
  const zone = () => state.timeZone ?? worlds.deviceZone();
  const clock = () => ({
    ...worldClock(
      { userZone: worlds.deviceZone(), timeZone: state.timeZone },
      now(),
    ),
    rate: worlds.rate?.() ?? 1,
  });
  let revision = 0;
  function setZone(value) {
    if (value !== null && !validZone(value))
      throw RangeError("请选择有效的世界时区");
    if ((state.timeZone ?? null) === value) return;
    state.timeZone = value ?? undefined;
    worlds.saveShared();
  }
  function commit(owner) {
    revision++;
    if (state.running) for (const member of state.members) member.due = now();
    worlds.saveShared();
    const ids = new Set(state.members.map((m) => m.id));
    if (owner) ids.add(owner);
    for (const id of ids)
      emitEvent(id, "onWeatherChange", {
        weather: state.weather,
        local: !!state.local,
        auto: !!state.auto,
        sky: state.skyPreset ?? state.weather,
        clock: clock(),
      });
  }
  function rotate(owner) {
    const others = skies.filter((w) => w !== state.weather);
    const minutes = 9 + random() * 12;
    const rule = growth?.policy?.(worlds.id(), "weather", {
      indoor: false,
      current: state.weather,
      choices: others,
      minutes,
    });
    state.weather = others.includes(rule?.next)
      ? rule.next
      : others[Math.floor(random() * others.length)];
    state.changeAt = now() + Math.floor((rule?.minutes ?? minutes) * 60000);
    commit(owner);
  }
  function advance() {
    if (state.auto && (!state.changeAt || state.changeAt <= now())) rotate();
    if (!state.local) return;
    const id = city();
    if (!id) return;
    const forecast = station.follow(id);
    const reading = forecast.data;
    if (reading && !reading.stale && reading.kind !== state.weather) {
      state.weather = reading.kind;
      commit();
    }
    return forecast;
  }
  function setWeather(kind, owner) {
    const mode = weatherMode[kind] ?? kind;
    if (kind !== "auto" && !skies.includes(mode)) throw RangeError("天气无效");
    state.local = false;
    state.auto = kind === "auto";
    state.skyPreset = mode === kind ? undefined : kind;
    if (state.auto) rotate(owner);
    else {
      state.weather = mode;
      delete state.changeAt;
      commit(owner);
    }
    return "世界天气已更新。";
  }
  async function followWeather(owner, cityId, mode = "independent") {
    if (!["user", "independent"].includes(mode))
      throw RangeError("无效位置模式");
    if (mode === "user" && !cityId) cityId = userCity();
    if (!Number.isSafeInteger(cityId) || cityId <= 0)
      throw RangeError("请先选择城市");
    const save = worlds.current().id,
      token = ++revision;
    const reading = await station.query(cityId);
    if (reading.stale) throw Error("当地天气未更新，已保留原设置。");
    if (token !== revision || save !== worlds.current().id)
      throw Error("世界或天气设置已变化，请重新选择城市。");
    if (mode === "user")
      db.prepare("INSERT OR REPLACE INTO user_position VALUES(1,?)").run(
        cityId,
      );
    state.cityId = mode === "independent" ? cityId : undefined;
    state.local = true;
    state.auto = false;
    delete state.changeAt;
    delete state.skyPreset;
    state.weather = reading.kind;
    commit(owner);
    return "世界已跟随" + reading.city + "的当地天气。";
  }
  async function queryWeather(_id, cityId, searchName) {
    if (cityId != null) return station.query(cityId);
    if (searchName && searchName !== station.place(city())?.name) {
      const options = await station.search(searchName);
      if (options.length !== 1)
        return {
          error: "请核对国家或地区再按 cityId 查询",
          options: options.map(({ id, region, zone }) => ({
            cityId: id,
            region,
            zone,
          })),
        };
      return station.query(options[0].id);
    }
    if (!city()) throw RangeError("请先设置世界天气城市");
    return station.query(city());
  }
  function climate(place, clock, weather) {
    const scene = nature(
      outdoors,
      state.weather,
      clock,
      state.moonUntil > clock.now,
    );
    if (weather && !weather.stale) {
      const speed = weather.windMs ?? 0;
      scene.gust = Math.min(
        2,
        Math.max(0, (weather.gustMs ?? speed) - speed) / 6,
      );
      if (weather.cloud != null) scene.overcast = weather.cloud / 100;
      if (weather.visibilityKm != null)
        scene.mist = Math.max(0, 1 - weather.visibilityKm / 8);
      if (weather.precipitationMm != null && weather.intervalMinutes > 0)
        scene.intensity = Math.min(
          1.8,
          0.34 +
            Math.sqrt(
              (weather.precipitationMm * 60) / weather.intervalMinutes,
            ) *
              0.42,
        );
    }
    if (place.indoor && !place.windows?.length) scene.moonVisible = false;
    return {
      ...scene,
      ...atmosphere(state, weather, scene),
      ...growth?.climate(worlds.id(), {
        place: outdoors,
        clock,
        weatherData: weather,
      }),
    };
  }
  function view(place = outdoors) {
    const forecast = advance(),
      time = clock(),
      weatherData = forecast?.data ?? null;
    const id = city(),
      current = station.place(id);
    return {
      saveId: worlds.current().id,
      weatherChoices: choices,
      clock: time,
      weather: state.weather,
      auto: !!state.auto,
      local: !!state.local,
      skyPreset: state.skyPreset,
      weatherData,
      weatherAfter:
        forecast?.delay ??
        (state.auto ? Math.max(0, state.changeAt - time.now) : null),
      currentCityId: id,
      userCityId: userCity(),
      userCity: station.place(userCity())?.name,
      currentCity: current?.name,
      currentRegion: current?.region,
      followsUser: !state.cityId,
      nature: climate(place, time, weatherData),
      moon: state.moonUntil > time.now,
      fx: state.fx?.until > time.now ? state.fx : null,
    };
  }
  function observation() {
    const v = view();
    return {
      weather: v.weather,
      weatherMode: v.local ? "local" : v.auto ? "random" : "manual",
      currentCityId: v.currentCityId,
      currentCity: v.currentCity,
      currentRegion: v.currentRegion,
      localWeather: v.weatherData,
      environment: v.nature,
    };
  }
  function moon(_id, full) {
    if (full && !nature(outdoors, state.weather, clock(), true).moonVisible)
      return "当前世界的天色或天气不适合看月亮。";
    state.moonUntil = full ? now() + 600000 : 0;
    worlds.saveShared();
    return full ? "十分钟满月布景已开启。" : "已恢复自然月相。";
  }
  function effect(fx) {
    state.fx = { ...fx, until: now() + fx.seconds * 1000 };
    worlds.saveShared();
  }
  return {
    clock,
    zone,
    setZone,
    setRate: worlds.setRate,
    setWeather,
    followWeather,
    queryWeather,
    advance,
    view,
    observation,
    moon,
    effect,
  };
}
