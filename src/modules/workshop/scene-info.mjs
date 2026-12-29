const weather = ["clear", "cloudy", "rain", "snow"];
const seasons = ["spring", "summer", "autumn", "winter"];
export function sceneInfo(value) {
  if (
    !value ||
    typeof value.indoor !== "boolean" ||
    !Array.isArray(value.weather) ||
    !Array.isArray(value.seasons) ||
    !Number.isSafeInteger(value.objects) ||
    value.objects < 0
  )
    throw Error("场景基础信息格式有误。");
  return {
    ...(value.kind === "town" ? { kind: "town" } : {}),
    indoor: value.indoor,
    weather: weather.filter((k) => value.weather.includes(k)),
    seasons: seasons.filter((k) => value.seasons.includes(k)),
    objects: value.objects,
  };
}
export function describeScene(db, location) {
  const row = db
    .prepare(
      "SELECT l.layout,s.layout AS editing FROM locations l LEFT JOIN stage_layout s ON s.owner=l.owner AND s.location=l.id WHERE l.id=?",
    )
    .get(location);
  const base = JSON.parse(row.layout),
    editing = JSON.parse(row.editing ?? "{}");
  const objects = editing.original
    ? base.objects
    : (editing.objects ?? base.objects);
  const variants = db
    .prepare("SELECT season FROM season_art WHERE location=?")
    .all(location);
  return {
    description:
      typeof base.description === "string"
        ? base.description.slice(0, 300)
        : "",
    scene: sceneInfo({
      indoor: base.indoor ?? false,
      weather: base.weather,
      seasons: variants.map((v) => v.season),
      objects: objects?.length ?? 0,
    }),
  };
}
