import { warm } from "../runtimes/service.mjs";
import { executeExtension } from "./extension.mjs";
const allowed = (m, loop) => m.scope === loop || m.scope === "shared";
export function runtime(db, available, settings, options) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS extension_state(owner TEXT,addon TEXT,version TEXT,tick INTEGER,body TEXT,PRIMARY KEY(owner,addon))",
  );
  const get = db.prepare(
    "SELECT * FROM extension_state WHERE owner=? AND addon=?",
  );
  const put = db.prepare(
    "INSERT OR REPLACE INTO extension_state VALUES(?,?,?,?,?)",
  );
  if (options.storage)
    db.exec(
      "CREATE TRIGGER IF NOT EXISTS clear_extension_state AFTER DELETE ON profiles BEGIN DELETE FROM extension_state WHERE owner=OLD.id; END",
    );
  const faults = new Map();
  const now = () => options.now?.() ?? Date.now();
  function run(owner, m, event, loop, scene, extra = {}, history) {
    const clock = history?.at ?? now();
    const prior = get.get(owner, m.id);
    const record = prior ? JSON.parse(prior.body) : {};
    const last = prior?.tick ?? null;
    if (!history && event === "onTick" && last != null && clock - last < 60000)
      return;
    const itemList = [
      ...(scene.place?.objects ?? []).map((o) => ({
        id: String(o.uid ?? o.index),
        name: o.name,
        kind: "furniture",
      })),
      ...(scene.items ?? []).map((o) => ({
        id: String(o.id),
        name: o.name,
        kind: "item",
      })),
    ];
    if (
      scene.dimension !== "3d" &&
      m.permissions.includes("objects") &&
      options.objects
    ) {
      const seen = new Set(itemList.map((o) => o.id));
      for (const item of options.objects(owner))
        if (!seen.has(item.id)) {
          seen.add(item.id);
          itemList.push(item);
        }
    }
    const weather = scene.weatherData?.stale ? null : scene.weatherData;
    const { config, general, models } = settings.read(m);
    const input = {
      event,
      loop,
      now: clock,
      elapsedMinutes:
        event === "onTick" && last != null
          ? Math.max(0, (clock - last) / 60000)
          : 0,
      state: record.state ?? {},
      environment: {
        dimension: scene.dimension ?? "2d",
        skinId: scene.skinId,
        rigId: scene.rigId,
        form: scene.form ?? "2d",
        wearing: scene.wearing,
        position: scene.destination,
        facing: scene.facing,
        location: scene.location,
        indoor: scene.place?.indoor,
        weather:
          weather?.label ??
          {
            clear: "晴",
            cloudy: "多云",
            rain: "雨",
            snow: "雪",
            fog: "大雾",
            overcast: "阴天",
            downpour: "暴雨",
            thunder: "雷雨",
          }[scene.nature?.sky ?? scene.weather],
        hour: Number(scene.clock?.local?.match(/(\d\d):/)?.[1] ?? 0),
        asleep: !!scene.asleep,
        temp: weather?.temp ?? null,
        feels: weather?.feels ?? null,
        windMs: weather?.windMs ?? null,
      },
      objects: itemList,
      config,
      general,
      models,
      query: String(extra.query ?? "").slice(0, 512),
      objectId: extra.objectId,
      skill: extra.skill,
      activity: extra.activity,
      social: extra.social,
      life: extra.life,
    };
    const out = executeExtension(m, input);
    const { state, senses, conditions, effect, metrics } = out;
    if (event === "beforeThink" && m.permissions.includes("senses")) {
      record.senses = senses ?? [];
      record.metrics = metrics ?? {};
    }
    if (
      state ||
      senses ||
      conditions ||
      effect ||
      metrics ||
      event === "onTick" ||
      event === "beforeThink"
    ) {
      if (state) record.state = state;
      if (senses) record.senses = senses;
      else if (event === "onTick") delete record.senses;
      if (conditions) record.conditions = conditions;
      if (metrics) record.metrics = metrics;
      if (effect)
        record.effect = { ...effect, until: clock + effect.seconds * 1000 };
      put.run(
        owner,
        m.id,
        m.version,
        event === "onTick" ? clock : last,
        JSON.stringify(record),
      );
    }
    return out;
  }
  function fire(owner, event, loop, scene = {}, extra = {}) {
    const result = [];
    for (const m of available(owner)) {
      if (
        m.entry !== "extension" ||
        !allowed(m, loop) ||
        !m.events.includes(event) ||
        (event === "invoke" && m.id !== extra.id)
      )
        continue;
      warm(m.requires);
      const key = owner + ":" + m.id + ":" + m.version;
      if (faults.get(key) > now()) continue;
      try {
        const out = run(owner, m, event, loop, scene, extra);
        if (out) result.push({ id: m.id, ...out });
        faults.delete(key);
      } catch (e) {
        if (event === "onTick" && !faults.has(key)) {
          faults.set(key, now() + 5000);
          console.warn(
            "[addon-replay]",
            m.id,
            event,
            String(e.message).slice(0, 90),
          );
          continue;
        }
        faults.set(key, now() + 60000);
        console.warn(
          "[addon-fault]",
          m.id,
          event,
          e.name,
          String(e.message).slice(0, 90),
        );
        try {
          options.rollback?.(m, event);
        } catch {}
      }
    }
    return result;
  }
  function view(owner, loop) {
    const senses = [],
      metrics = {},
      labels = {},
      conditions = {},
      effects = [];
    for (const m of available(owner)) {
      if (m.entry !== "extension") continue;
      const row = get.get(owner, m.id);
      if (row?.version !== m.version) continue;
      const data = JSON.parse(row.body);
      if (!loop || allowed(m, loop) || m.scope === "world") {
        for (const text of data.senses ?? []) senses.push({ id: m.id, text });
        if (data.metrics) {
          metrics[m.id] = data.metrics;
          labels[m.id] = m.name;
        }
        if (data.conditions) Object.assign(conditions, data.conditions);
        if (data.effect?.until > now()) effects.push(data.effect);
      }
    }
    return { senses: senses.slice(0, 8), metrics, labels, conditions, effects };
  }
  function pulse(owner, scene) {
    for (const loop of ["world", "character"])
      fire(owner, "onTick", loop, scene);
  }
  function invoke(owner, id, query, loop, scene) {
    if (
      typeof id !== "string" ||
      (typeof query === "string" && query.length > 512)
    )
      return { error: "工具 ID 或输入长度无效" };
    const out = fire(owner, "invoke", loop, scene, { id, query })[0];
    if (!out) return { error: "扩展未启用、作用域不符或执行失败" };
    return { answer: out.answer, senses: out.senses, metrics: out.metrics };
  }
  function lifeModules(owner) {
    return available(owner).filter(
      (m) =>
        m.entry === "extension" &&
        allowed(m, "character") &&
        m.permissions.includes("life") &&
        m.events.includes("onLife"),
    );
  }
  function captureLife(owner) {
    return lifeModules(owner).flatMap((m) => {
      const row = get.get(owner, m.id);
      if (row && row.version !== m.version) return [];
      return [
        {
          addon: m.id,
          version: m.version,
          tick: row?.tick ?? null,
          body: row?.body ?? "{}",
        },
      ];
    });
  }
  function replayLife(owner, baseline, events, sceneAt, finish) {
    const modules = lifeModules(owner);
    for (const row of baseline) {
      const m = modules.find(
        (mod) => mod.id === row.addon && mod.version === row.version,
      );
      if (!m) continue;
      let asleep = false;
      const deliver = (event, at, life) => {
        if (!m.events.includes(event)) return;
        run(
          owner,
          m,
          event,
          "character",
          { ...sceneAt(at), asleep },
          { life },
          { at },
        );
      };
      put.run(owner, m.id, m.version, row.tick, row.body);
      for (const e of events) {
        if (e.kind === "sleep" || e.kind === "wake") {
          asleep = e.kind === "sleep";
          deliver(asleep ? "onSleep" : "onWake", e.at);
        }
        deliver("onLife", e.at, {
          kind: e.kind,
          amount: e.amount ?? 1,
          minutes: e.minutes ?? 0,
        });
      }
      deliver("onTick", finish);
    }
  }
  function pause(id) {
    db.prepare("UPDATE extension_state SET tick=NULL WHERE addon=?").run(id);
  }
  function replayTick(owner, module, scene) {
    db.exec("SAVEPOINT probe_tick");
    try {
      pause(module.id);
      run(
        owner,
        module,
        "onTick",
        module.scope === "world" ? "world" : "character",
        scene,
      );
    } finally {
      db.exec("ROLLBACK TO probe_tick; RELEASE probe_tick");
    }
  }
  return {
    fire,
    view,
    pulse,
    invoke,
    pause,
    replayTick,
    captureLife,
    replayLife,
  };
}
