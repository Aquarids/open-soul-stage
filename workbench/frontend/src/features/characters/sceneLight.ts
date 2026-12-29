import * as T from "three";
import { daylight } from "../../../../../src/modules/world/daylight.mjs";
import type { Model } from "./assembly";
import type { Environment } from "./environment";

export function sceneLight(
  model: Model | null,
  rig: Record<string, T.Group>,
  el: HTMLElement,
  sun: T.DirectionalLight,
  ambient: T.HemisphereLight,
) {
  const layers = Object.entries(rig)
    .filter(([key]) => key.startsWith("room:sky.") || key.includes("/sky."))
    .map(([key, group]) => {
      const role = key.slice(key.lastIndexOf("sky.") + 4);
      const surfaces = group.children.flatMap((o) =>
        o instanceof T.Mesh
          ? [{ material: o.material, original: o.material.color.clone() }]
          : [],
      );
      return { role, group, surfaces };
    });
  let prev = "";
  return (
    time: { now: number; zone: string } | undefined,
    weather: string,
    dim = false,
    air?: Environment["nature"],
  ) => {
    const stamp = time?.now ?? Date.now(),
      zone = time?.zone ?? "UTC";
    const key = [
      Math.floor(stamp / 60000),
      zone,
      weather,
      dim,
      air?.overcast,
      air?.moonVisible,
    ].join("/");
    if (prev === key) return;
    prev = key;
    const { day, gold } = daylight(new Date(stamp), zone);
    const clear = weather === "clear" || !weather;
    const cover = air?.overcast ?? (clear ? 0.12 : 0.8);
    const night = day === 0;
    const top = new T.Color(clear ? "#589ce1" : "#8b9eaf").lerp(
      new T.Color("#a186af"),
      gold * 0.6,
    );
    const low = new T.Color(clear ? "#e6f5ff" : "#e1e7ec").lerp(
      new T.Color("#ffb585"),
      gold,
    );
    const horizon = new T.Color("#46567f").lerp(low, day);
    el.style.background =
      "linear-gradient(#" +
      new T.Color("#151e43").lerp(top, day).getHexString() +
      ",#" +
      horizon.getHexString() +
      " 58%,#647897)";
    sun.intensity = dim ? 0.29 : 0.53 + day * (1.56 - cover * 1.15);
    ambient.intensity = dim ? 0.87 : 1.21 + day * (0.67 - cover * 0.37);
    for (const { role, group, surfaces } of layers) {
      if (role === "moon" || role === "stars") {
        group.visible =
          role === "moon"
            ? night && (air?.moonVisible ?? clear)
            : night && cover < 0.55;
        continue;
      }
      const t = Number(role);
      for (const { material, original } of surfaces) {
        const target =
          role === "city"
            ? new T.Color("#9fb8cf")
            : role === "windows"
              ? new T.Color("#caddf0")
              : low
                  .clone()
                  .lerp(
                    top,
                    T.MathUtils.clamp(
                      (t - 12) /
                        Math.max(1, (model?.environment?.skySteps ?? 50) - 14),
                      0,
                      1,
                    ),
                  );
        material.color.copy(original).lerp(target, day);
      }
    }
  };
}
