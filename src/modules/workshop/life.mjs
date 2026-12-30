export function lifeExtensions(runtime, world, memory) {
  function feelings(id) {
    const data = runtime.view(id, "character"),
      metrics = {};
    for (const values of Object.values(data.metrics)) {
      for (const [key, value] of Object.entries(values))
        if (["hunger", "thirst", "fatigue"].includes(key))
          metrics[key] = Math.round(value);
    }
    return { signals: data.senses.map((s) => s.text), metrics };
  }
  return {
    captureLife: runtime.captureLife,
    replayLife(id, baseline, events, zone, finish) {
      runtime.replayLife(
        id,
        baseline,
        events,
        (at) => ({
          dimension: "3d",
          clock: {
            now: at,
            zone,
            local: new Date(at).toLocaleTimeString("sv-SE", { timeZone: zone }),
          },
        }),
        finish,
      );
      return feelings(id);
    },
    experience(id, life) {
      runtime.fire(
        id,
        "onLife",
        "character",
        { asleep: memory.sleeping(id), clock: world.sharedClock(id).clock },
        { life },
      );
      return feelings(id);
    },
    sense(id, thinking) {
      const scene = { ...world.snapshot(id), asleep: memory.sleeping(id) };
      runtime.pulse(id, scene);
      if (thinking) runtime.fire(id, "beforeThink", "character", scene);
      return feelings(id);
    },
    opportunities(id, room, objects) {
      return runtime
        .fire(id, "opportunities", "character", {
          dimension: "3d",
          location: room,
          place: { objects },
          clock: world.sharedClock(id).clock,
        })
        .flatMap((r) =>
          (r.activities ?? []).map(
            ({
              objectId,
              kind,
              title,
              mode,
              effort,
              product,
              productType,
            }) => ({
              target: [r.id, objectId, kind].join(":"),
              objectId,
              kind,
              title,
              mode,
              effort,
              ...(kind === "cook"
                ? { product }
                : kind === "prepare"
                  ? { product, productType }
                  : {}),
            }),
          ),
        );
    },
  };
}
