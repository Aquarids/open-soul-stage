export const weatherMode = {
  downpour: "rain",
  thunder: "rain",
  fog: "cloudy",
  overcast: "cloudy",
};
export function atmosphere(room, reading, scene) {
  const obs = reading?.stale ? null : reading;
  const rain = room.weather === "rain";
  const rate =
    obs?.intervalMinutes > 0
      ? ((obs.precipitationMm ?? 0) * 60) / obs.intervalMinutes
      : 0;
  let sky =
    !room.auto && !room.local && weatherMode[room.skyPreset] === room.weather
      ? room.skyPreset
      : room.weather;
  if (obs) {
    if (rain && [95, 96, 99].includes(obs.code)) sky = "thunder";
    else if (rain && (rate >= 8 || [65, 82].includes(obs.code)))
      sky = "downpour";
    else if (
      [45, 48].includes(obs.code) ||
      (obs.visibilityKm != null && obs.visibilityKm < 1)
    )
      sky = "fog";
    else if (room.weather === "cloudy" && (obs.code === 3 || obs.cloud >= 92))
      sky = "overcast";
  }
  const storm = sky === "thunder" || sky === "downpour";
  const overcast = Math.max(
    storm || sky === "overcast" ? 0.96 : rain ? 0.64 : 0,
    scene.overcast ?? { clear: 0.12, cloudy: 0.6, snow: 0.8 }[sky] ?? 0.75,
  );
  const mist = Math.max(
    sky === "fog" ? 0.94 : storm ? 0.24 : 0,
    scene.mist ?? 0,
  );
  const wind = obs?.windMs ?? (storm ? 9 : scene.wind * 3);
  const angle = ((obs?.windDeg ?? 270) * Math.PI) / 180;
  const cross = -Math.sin(angle);
  return {
    sky,
    overcast,
    mist,
    wind: Math.min(2.4, wind / 3),
    drift: cross * Math.min(2.4, wind / 3),
    cloudSpeed: wind * (Math.abs(cross) < 0.15 ? 0.15 : cross),
    intensity: storm
      ? Math.max(1.85, scene.intensity ?? 0)
      : (scene.intensity ?? 1),
    moonVisible: scene.moonVisible && overcast < 0.86 && mist < 0.65,
  };
}
