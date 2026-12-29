import { worldEnvironment } from "./environment.mjs";
import { postureNames } from "../avatar/motion/posture.mjs";
import { grounded, groundPlane } from "./ground.mjs";
import { repairProp } from "./prop-repair.mjs";
import { defaultSceneObjects, maxSceneObjects } from "./object-limits.mjs";
import { weatherStation } from "./weather.mjs";

import { routeAt, wrap } from "./route.mjs";
import { ensurePresence } from "./presence.mjs";
import { randomUUID } from "node:crypto";
import {
  seasonalPlate,
  drawScene,
  bedroom,
  kitchen,
  bathroom,
  home,
  idles,
  planEffect,
} from "./design.mjs";
export function worldService(
  db,
  models,
  {
    settings,
    worlds,
    now = Date.now,
    random = Math.random,
    station = weatherStation(db, { now }),
    draw = drawScene,
    effect = planEffect,
    experience,
    kit,
    growth,
    calibrate,
  },
) {
  db.exec(`CREATE TABLE IF NOT EXISTS locations(id TEXT PRIMARY KEY,owner TEXT NOT NULL,name TEXT NOT NULL,layout TEXT NOT NULL,mime TEXT NOT NULL,image BLOB NOT NULL,UNIQUE(owner,name));
 CREATE TABLE IF NOT EXISTS scene_objects(location TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,idx INTEGER NOT NULL,image BLOB NOT NULL,PRIMARY KEY(location,idx));
 CREATE TABLE IF NOT EXISTS scene_distance(location TEXT PRIMARY KEY REFERENCES locations(id) ON DELETE CASCADE,mime TEXT NOT NULL,image BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS season_art(location TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,season TEXT NOT NULL,mime TEXT NOT NULL,image BLOB NOT NULL,PRIMARY KEY(location,season));
 CREATE TABLE IF NOT EXISTS surroundings(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,state TEXT NOT NULL,last_activity INTEGER NOT NULL);`);
  db.exec(
    "CREATE TABLE IF NOT EXISTS user_position(id INTEGER PRIMARY KEY CHECK(id=1),city_id INTEGER NOT NULL REFERENCES geo_cities(id))",
  );
  const environment = worldEnvironment(db, worlds, station, {
    now,
    random,
    growth,
    emitEvent,
  });
  ensurePresence(db);
  const show = db.prepare(
    "UPDATE stage_presence SET away=NULL WHERE owner=? AND away IS NOT NULL",
  );
  const jobs = new Map();
  db.exec(
    "CREATE TABLE IF NOT EXISTS environment_jobs(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,name TEXT NOT NULL,description TEXT,enter_scene INTEGER,phase TEXT,error TEXT,updated INTEGER)",
  );
  const mark = (id, job) =>
    db
      .prepare("INSERT OR REPLACE INTO environment_jobs VALUES(?,?,?,?,?,?,?)")
      .run(
        id,
        job.name,
        job.description ?? "",
        Number(job.enter),
        job.phase,
        job.error ?? null,
        now(),
      );
  for (const row of db.prepare("SELECT * FROM environment_jobs").all()) {
    const job = {
      name: row.name,
      description: row.description,
      enter: !!row.enter_scene,
      phase: row.phase,
      error: row.error || "环境准备被中断，可重试。",
    };
    jobs.set(row.owner, job);
  }
  let resident = () => undefined;
  const save = (id, state) =>
    db
      .prepare("UPDATE surroundings SET state=? WHERE owner=?")
      .run(JSON.stringify(worlds.flatState(state, !!resident(id))), id);
  function emitEvent(owner, event, scene, extra) {
    const runtime = growth?.workshop?.runtime;
    for (const loop of ["character", "world"])
      runtime?.fire(owner, event, loop, scene, extra);
  }
  const roomScene = (key) => {
    const pack = worlds.pack().world.rooms?.[key];
    return pack
      ? db
          .prepare("select location from world_scene_links where id=?")
          .get(pack)?.location
      : null;
  };
  function layout(id, key) {
    const place = baseLayout(key);
    const result = kit ? kit.decorate(id, key, place) : place;
    if (growth?.position && result.objects?.length && !result.original) {
      result.objects = grounded(
        result.objects.map((o) =>
          o.metric || o.asset || o.furnitureId
            ? o
            : growth.position(id, result, o),
        ),
        result.ground ?? groundPlane(result),
      );
    }
    const sceneId = roomScene(key);
    if (sceneId)
      return { ...result, sceneId, name: key === "home" ? "家" : result.name };
    return result;
  }
  function baseLayout(key) {
    const mapped = roomScene(key);
    if (mapped) key = mapped;
    if (key === "home") return home;
    if (key === "bedroom") return bedroom;
    if (key === "kitchen") return kitchen;
    if (key === "bathroom") return bathroom;
    const row = db
      .prepare("SELECT layout FROM locations WHERE id=? AND owner=?")
      .get(key, worlds.id());
    if (!row) throw Error("没有这个场景");
    return JSON.parse(row.layout);
  }
  const readState = db.prepare(
    "SELECT state,last_activity FROM surroundings WHERE owner=?",
  );
  const createState = db.prepare(
    "INSERT OR IGNORE INTO surroundings VALUES(?,?,?)",
  );
  function baseState(id) {
    let row = readState.get(id);
    if (!row) {
      createState.run(id, JSON.stringify({ idle: "auto" }), now());
      row = readState.get(id);
    }
    const live = resident(id);
    const state = worlds.flatState(JSON.parse(row.state), !!live);
    state.location ??= live?.homeRoom ?? "home";
    return { state, row };
  }
  function read(id) {
    const { state, row } = baseState(id);
    return {
      state,
      place: layout(id, state.location),
      last: row.last_activity,
    };
  }
  function syncClock(_id, userZone, override) {
    worlds.syncDeviceZone(userZone);
    if (override !== undefined) environment.setZone(override);
    return environment.clock();
  }
  function behavior(id, place, state = baseState(id).state, ambient) {
    const space = place.walk ? place.walk[1] - place.walk[0] : 1;
    const idle =
      state.idle === "auto"
        ? growth?.policy?.(id, "idle", {
            indoor: place.indoor,
            weather: ambient?.weather ?? worlds.shared.weather,
            space,
            hour: Number(
              (ambient?.clock ?? environment.clock()).local?.match(
                /(\d\d):/,
              )?.[1] ?? 0,
            ),
          })?.mode
        : state.idle;
    return {
      stance: state.stance ?? "auto",
      idle: idle === "wander" && space < 0.1 ? "distant" : (idle ?? "auto"),
    };
  }
  function snapshot(id) {
    const { state, place, last } = read(id);
    const minutes = settings().idleMinutes;
    const job = jobs.get(id);
    const ambient = environment.view(place);
    const displayed = state.viewer ? layout(id, state.viewer.location) : place;
    return {
      ...state,
      ...behavior(id, place, state, ambient),
      transition: growth?.policy?.(id, "transition", {
        indoor: displayed.indoor,
        objects: displayed.objects?.length ?? 0,
        weather: ambient.weather,
      }),
      canDiagnose:
        !!growth?.canEvolve?.() && !!models.vision?.status?.().available,
      ...(kit ? kit.view(id) : {}),
      ...ambient,
      viewer: state.viewer
        ? { ...state.viewer, name: layout(id, state.viewer.location).name }
        : null,
      place,
      locations: [
        { id: "home", name: home.name },
        { id: "bedroom", name: bedroom.name },
        { id: "kitchen", name: kitchen.name },
        { id: "bathroom", name: bathroom.name },
        ...db
          .prepare(
            "SELECT id,name FROM locations WHERE owner=? ORDER BY rowid DESC",
          )
          .all(worlds.id())
          .filter(
            (loc) =>
              !Object.keys(worlds.pack().world.rooms ?? {}).some(
                (key) => roomScene(key) === loc.id,
              ),
          ),
      ],
      job: job
        ? {
            name: job.name,
            phase: job.phase,
            enter: job.enter,
            retryable: !job.seasonal,
            error: job.error,
          }
        : null,
      wakeAfter: minutes ? Math.max(0, last + minutes * 60000 - now()) : null,
    };
  }
  function register(id, result) {
    const { place, bytes, type } = result;
    const existing = db
      .prepare("SELECT id FROM locations WHERE owner=? AND name=?")
      .get(worlds.id(), place.name);
    if (existing) return existing.id;
    const key = randomUUID();
    db.exec("SAVEPOINT register_scene");
    try {
      db.prepare("INSERT INTO locations VALUES(?,?,?,?,?,?)").run(
        key,
        worlds.id(),
        place.name,
        JSON.stringify(place),
        type,
        bytes,
      );
      if (result.distance)
        db.prepare("INSERT INTO scene_distance VALUES(?,?,?)").run(
          key,
          result.distance.type,
          result.distance.bytes,
        );
      const insert = db.prepare("INSERT INTO scene_objects VALUES(?,?,?)");
      for (const [index, file] of (result.files ?? []).entries())
        insert.run(key, index, file.bytes);
      if (result.space)
        kit.publishSpace(id, key, result.space.place, result.space.reviewed);
      db.exec("RELEASE register_scene");
      return key;
    } catch (error) {
      db.exec("ROLLBACK TO register_scene; RELEASE register_scene");
      throw error;
    }
  }
  function view(id) {
    const actor = snapshot(id);
    const room = actor.viewer;
    if (!room) return actor;
    const place = layout(id, room.location);
    return {
      ...actor,
      ...room,
      place,
      ...environment.view(place),
      route: undefined,
      actorPlace: actor.place.name,
    };
  }
  function viewerMove(id, key) {
    const { state, place } = read(id);
    const from = state.viewer?.location ?? state.location;
    if (key === "exit") {
      if (state.viewer || !place.indoor) return;
      if (from === "home") {
        if (!state.previous || layout(id, state.previous).indoor) return;
        key = state.previous;
      } else
        key =
          state.previous && layout(id, state.previous).indoor
            ? state.previous
            : "home";
    } else if (key === "rejoin") key = state.location;
    if (key === from) return;
    const destination = layout(id, key);
    state.viewer = key === state.location ? null : { location: key };
    save(id, state);
    experience?.(
      id,
      "用户来到了" + destination.name + "，角色在" + place.name + "。",
    );
    return {
      viewer: destination.name,
      actor: place.name,
      separated: !!state.viewer,
    };
  }
  function selectView(id, key) {
    if (read(id).state.viewer) return viewerMove(id, key);
    return move(id, key);
  }
  function move(id, key) {
    const place = layout(id, key);
    const job = jobs.get(id);
    if (job) job.enter = false;
    if (job?.error) jobs.delete(id);
    const { state } = read(id);
    const joining = state.viewer?.location === key ? state.viewer : null;
    db.exec("SAVEPOINT actor_arrival");
    try {
      if (state.location !== key) show.run(id);
      save(id, {
        ...state,
        route: undefined,
        actorFoot: undefined,
        destination: undefined,
        previous: state.location === key ? state.previous : state.location,
        viewer: joining ? null : state.viewer,
        location: key,
        idle: "auto",
      });
      db.exec("RELEASE actor_arrival");
    } catch (error) {
      db.exec("ROLLBACK TO actor_arrival; RELEASE actor_arrival");
      throw error;
    }
    if (state.location !== key)
      experience?.(id, "角色来到了" + place.name + "。");
    if (state.location !== key) emitEvent(id, "onSceneEnter", snapshot(id));
    return place.name;
  }
  function rejoin(id) {
    const { state, place } = read(id);
    if (state.viewer) return move(id, state.viewer.location);
    if (show.run(id).changes) experience?.(id, "角色回到了镜头前。");
    return place.name;
  }
  function travel(
    id,
    name,
    description,
    prepareOnly = false,
    layerLimit = settings().sceneLayerLimit ?? defaultSceneObjects,
  ) {
    if (name === "客厅") name = "home";
    const origin = snapshot(id);
    const existing = origin.locations.find(
      (l) => l.name === name || l.id === name,
    );
    if (existing && prepareOnly)
      return "已有场景「" + existing.name + "」，仍在原处。";
    if (existing) {
      if (jobs.get(id)?.error) {
        jobs.delete(id);
        db.prepare("DELETE FROM environment_jobs WHERE owner=?").run(id);
      }
      return "来到了" + move(id, existing.id) + "。";
    }
    const pending = jobs.get(id);
    if (
      pending?.name === name &&
      !pending.error &&
      !prepareOnly &&
      !pending.seasonal
    )
      pending.enter = true;
    if (pending && !pending.error)
      return "正在准备" + pending.name + "，暂时还在原处。";
    const plan = growth?.policy?.(id, "scene", {
      limit: layerLimit,
      fromIndoor: origin.place.indoor,
      weather: origin.weather,
      prepareOnly,
    });
    layerLimit = Math.min(layerLimit, Math.round(plan?.objects ?? layerLimit));
    const job = { name, description, phase: "准备场景", enter: !prepareOnly };
    mark(id, job);
    jobs.set(id, job);
    job.ready = Promise.resolve()
      .then(() =>
        draw(
          models,
          name,
          description,
          (s) => {
            job.phase = s;
            mark(id, job);
          },
          origin.clock,
          {
            from: origin.place.name,
            focus: plan?.focus,
            description: origin.place.description,
            indoor: origin.place.indoor,
            weather: origin.weather,
            localWeather: origin.weatherData,
            ...origin.nature,
          },
          layerLimit,
          growth,
          { owner: id, repairs: settings().furnitureRepairLimit ?? 10 },
        ),
      )
      .then(async (result) => {
        if (calibrate && kit) {
          const place = kit.decorate(id, randomUUID(), result.place);
          const reviewed = await calibrate(
            id,
            null,
            place,
            (phase) => {
              job.phase = phase;
              mark(id, job);
            },
            result,
          );
          result.space = { place, reviewed };
        }
        if (!db.prepare("SELECT 1 FROM profiles WHERE id=?").get(id)) return;
        job.phase = "保存场景";
        mark(id, job);
        const key = register(id, result);
        if (job.enter) move(id, key);
        db.prepare("DELETE FROM environment_jobs WHERE owner=?").run(id);
        jobs.delete(id);
        return job.enter
          ? "已到达「" + name + "」。"
          : "场景已准备好，留在原处。";
      })
      .catch((error) => {
        if (!db.prepare("SELECT 1 FROM profiles WHERE id=?").get(id)) return;
        const reason = error.status
          ? "HTTP " + error.status
          : error instanceof SyntaxError
            ? "返回格式错误"
            : error.message === "场景没有可用的站立区域"
              ? "没有可用的站立区域"
              : error.name === "TimeoutError"
                ? "请求超时"
                : error.message === "empty response"
                  ? "返回为空"
                  : error.message === "image"
                    ? "图像无效"
                    : "服务未完成";
        job.error = job.phase + "失败（" + reason + "），已保留原场景。";
        console.warn(
          "[scene-error]",
          id,
          job.phase,
          reason,
          error.code?.startsWith?.("SQLITE") ? error.code : "",
        );
        mark(id, job);
        return job.error;
      });
    return (
      "正在准备" +
      name +
      "的场景，" +
      (prepareOnly ? "完成后收录，留在原处。" : "完成后再过去。")
    );
  }
  function seasons(id) {
    const current = view(id);
    if (current.place.indoor || (jobs.get(id)?.ready && !jobs.get(id)?.error))
      return;
    const key = current.location;
    const file = db
      .prepare("SELECT mime,image FROM locations WHERE id=? AND owner=?")
      .get(key, worlds.id());
    if (!file) return;
    const base =
      "data:" +
      file.mime +
      ";base64," +
      Buffer.from(file.image).toString("base64");
    const job = {
      name: current.place.name,
      enter: false,
      seasonal: true,
      phase: "准备四季画面",
    };
    jobs.set(id, job);
    job.ready = (async () => {
      let misses = 0;
      for (const season of ["spring", "summer", "autumn", "winter"]) {
        const place = layout(id, key);
        if (place.seasons?.includes(season)) continue;
        job.phase =
          "正在绘制" +
          { spring: "春天", summer: "夏天", autumn: "秋天", winter: "冬天" }[
            season
          ] +
          "的" +
          place.name;
        try {
          const art = await seasonalPlate(models, base, season);
          const latest = layout(id, key);
          db.prepare("INSERT OR REPLACE INTO season_art VALUES(?,?,?,?)").run(
            key,
            season,
            art.type,
            art.bytes,
          );
          latest.seasons = [...new Set([...(latest.seasons ?? []), season])];
          db.prepare(
            "UPDATE locations SET layout=? WHERE id=? AND owner=?",
          ).run(JSON.stringify(latest), key, worlds.id());
        } catch {
          misses++;
        }
      }
      if (misses) job.error = "部分季节画面未通过，已保留原景，可以重试。";
      else jobs.delete(id);
    })().catch(() => {
      job.error = "四季画面暂未完成。";
    });
  }
  return {
    kit,
    environment,
    bindResident(read) {
      resident = read;
    },
    behavior,
    editObjects(id, location, edits) {
      if (
        !Array.isArray(edits) ||
        !edits.length ||
        edits.length > maxSceneObjects
      )
        throw RangeError("布置数量有误");
      db.exec("SAVEPOINT stage_edits");
      try {
        const moved = new Set();
        for (const edit of edits) {
          if (
            !["toggle", "move", "add", "remove", "depth", "size"].includes(
              edit?.op,
            )
          )
            throw RangeError("未知操作");
          if (edit.op === "move") {
            const { uid, x, y } = edit;
            if (
              typeof uid !== "string" ||
              moved.has(uid) ||
              !Number.isFinite(x) ||
              !Number.isFinite(y) ||
              x < 0 ||
              x > 1 ||
              y < 0 ||
              y > 1
            )
              throw RangeError("物件位置无效");
            moved.add(uid);
          }
          this.edit(id, { ...edit, location });
        }
        db.exec("RELEASE stage_edits");
      } catch (error) {
        db.exec("ROLLBACK TO stage_edits; RELEASE stage_edits");
        throw error;
      }
    },
    edit(id, input, viewer = false) {
      const current = viewer ? view(id) : snapshot(id);
      if (!kit || input.location !== current.location)
        throw Error("场景已切换");
      if (input.op === "move" && current.route && Number.isFinite(input.x)) {
        const obj = current.place.objects.find((o) => o.uid === input.uid);
        if (obj?.rate)
          input = {
            ...input,
            x: wrap(input.x + routeAt(current.route, now()).offset * obj.rate),
          };
      }
      kit.edit(id, current.location, current.place, input);
      if (
        input.uid &&
        ["move", "toggle", "switch", "size", "turn"].includes(input.op)
      )
        emitEvent(id, "onUse", current, { objectId: input.uid });
      if (input.op === "original") this.stopWalk(id);
    },
    stopWalk(id) {
      const { state } = read(id);
      if (!state.route) return;
      state.route = {
        start: routeAt(state.route, now()).offset,
        at: now(),
        speed: 0,
        seconds: 0,
      };
      save(id, state);
    },
    walkTo(id, target) {
      const { state, place } = read(id);
      if (
        !["window", "left", "right", "near", "far", "center"].includes(
          target,
        ) ||
        (target === "window" && !place.windows?.length)
      )
        throw RangeError("地点不可达");
      const direction =
        target === "window" || target === "far"
          ? "back"
          : target === "left" || target === "right"
            ? target
            : "front";
      if (kit?.view(id).sheets.length) kit.face(id, direction);
      delete state.actorFoot;
      state.destination = target;
      state.route = {
        start: routeAt(state.route, now()).offset,
        at: now(),
        speed: 0,
        seconds: 0,
      };
      save(id, state);
    },
    face(id, direction) {
      kit.face(id, direction);
      this.stopWalk(id);
    },
    stroll(id, direction, seconds = 12) {
      const { place, state } = read(id);
      if (
        place.indoor ||
        !place.road ||
        !["left", "right"].includes(direction) ||
        !Number.isFinite(seconds) ||
        seconds < 0 ||
        seconds > 300
      )
        throw RangeError("这里没有可通行的步道");
      const prev = kit.view(id).facing;
      kit.face(id, direction);
      state.destination = undefined;
      state.route = {
        start: routeAt(state.route, now()).offset,
        at: now(),
        delay:
          prev === direction
            ? 0
            : prev === "left" || prev === "right"
              ? 0.74
              : prev === "front" && kit.view(id).whole
                ? 0.54
                : 0.3,
        speed:
          (direction === "right" ? 1 : -1) *
          (growth?.policy?.(id, "walk", {
            seconds,
            direction,
            weather: worlds.shared.weather,
          })?.speed ?? 0.102),
        seconds,
      };
      save(id, state);
    },
    observe(id, position) {
      if (resident(id)) return;
      const foot = position?.foot;
      if (
        !foot ||
        ![foot.x, foot.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
      )
        return;
      const { state } = read(id);
      if (state.viewer || position.location !== state.location) return;
      state.actorFoot = { x: foot.x, y: foot.y, at: now() };
      save(id, state);
    },
    inspectSpace(id) {
      if (
        !calibrate ||
        !kit ||
        this.preparing?.(id) ||
        (jobs.get(id)?.ready && !jobs.get(id)?.error)
      )
        throw Error("当前无法检修");
      const { state, place } = read(id),
        loc = state.location;
      if (place.original || state.viewer) throw Error("请先返回当前分层场景");
      const job = { name: place.name, phase: "空间检修", seasonal: true };
      jobs.set(id, job);
      job.ready = Promise.resolve()
        .then(() =>
          calibrate(id, loc, place, (phase) => {
            job.phase = phase;
          }),
        )
        .then((result) => {
          if (!result.unchanged) kit.publishSpace(id, loc, place, result);
          jobs.delete(id);
          return result.unchanged
            ? "空间检修通过，原有布置无需调整。"
            : "空间检修通过，已重新标定地面、尺寸和通路。";
        })
        .catch((e) => {
          console.warn(
            "[space-review]",
            id,
            job.phase,
            e.status ?? e.log?.at(-1)?.problem ?? e.name,
          );
          job.error = job.phase + "未通过，已保留原布置。";
          return job.error;
        });
      return job.ready;
    },
    async checkProp(id, cmd) {
      if (cmd.op === "engineer" && !growth?.canEvolve?.())
        throw Error("请先启用天理自进化模型。");
      if (this.preparing?.(id)) throw Error("环境准备中");
      const job = {
        name: "独立物件",
        phase: "检视场景物件",
        enter: false,
        seasonal: true,
      };
      jobs.set(id, job);
      try {
        job.ready = repairProp(this, models, db, id, cmd, growth);
        return await job.ready;
      } finally {
        if (jobs.get(id) === job) jobs.delete(id);
      }
    },
    pendingScene(id) {
      const j = jobs.get(id);
      return !j?.error ? j?.ready : undefined;
    },
    retryScene(id) {
      const job = jobs.get(id);
      if (!job?.error || job.seasonal) throw Error("没有可重试场景");
      return travel(id, job.name, job.description, !job.enter);
    },
    snapshot,
    flatLocation: (id) => baseState(id).state.location,
    sharedClock(id) {
      const { row } = baseState(id);
      const minutes = settings().idleMinutes;
      return {
        clock: environment.clock(),
        wakeAfter: minutes
          ? Math.max(0, row.last_activity + minutes * 60000 - now())
          : null,
      };
    },
    layout,
    searchCities: station.search,
    queryWeather: environment.queryWeather,
    followWeather: environment.followWeather,
    syncClock,
    view,
    viewerMove,
    selectView,
    rejoin,
    seasons,
    moon: environment.moon,
    register,
    move,
    travel,
    weather: (id, kind, manual = false) =>
      !manual && worlds.shared.local
        ? "世界正在跟随当地天气，已保留实况。"
        : environment.setWeather(kind, id),
    object: (key, index) =>
      db
        .prepare(
          "SELECT o.image FROM scene_objects o JOIN locations l ON l.id=o.location WHERE l.owner=? AND o.location=? AND o.idx=?",
        )
        .get(worlds.id(), roomScene(key) ?? key, index)?.image,
    distance: (key) =>
      db
        .prepare(
          "SELECT s.image,s.mime FROM scene_distance s JOIN locations l ON l.id=s.location WHERE l.owner=? AND s.location=?",
        )
        .get(worlds.id(), roomScene(key) ?? key),
    image: (key, season) =>
      (season &&
        db
          .prepare(
            "SELECT s.image,s.mime FROM season_art s JOIN locations l ON l.id=s.location WHERE l.owner=? AND s.location=? AND s.season=?",
          )
          .get(worlds.id(), roomScene(key) ?? key, season)) ||
      db
        .prepare("SELECT image,mime FROM locations WHERE owner=? AND id=?")
        .get(worlds.id(), roomScene(key) ?? key),
    touch(id) {
      baseState(id);
      db.prepare("UPDATE surroundings SET last_activity=? WHERE owner=?").run(
        now(),
        id,
      );
    },
    claim(id) {
      const minutes = settings().idleMinutes;
      if (!minutes) return false;
      baseState(id);
      return (
        db
          .prepare(
            "UPDATE surroundings SET last_activity=? WHERE owner=? AND last_activity<=?",
          )
          .run(now(), id, now() - minutes * 60000).changes === 1
      );
    },
    posture(id, mode) {
      if (mode !== "auto" && !postureNames.includes(mode))
        throw RangeError("未知姿态");
      const { state } = baseState(id);
      state.stance = mode === "auto" ? undefined : mode;
      save(id, state);
    },
    idle(id, mode) {
      const { state } = baseState(id);
      state.idle = idles.includes(mode) ? mode : "auto";
      save(id, state);
    },
    async effect(id, description, signal) {
      const current = this.snapshot(id),
        saveId = worlds.current().id;
      const design = await effect(models, current, description, signal);
      if (
        saveId !== worlds.current().id ||
        current.location !== this.snapshot(id).location
      )
        return;
      const tuned = {
        ...design,
        ...growth?.policy?.(id, "particles", {
          indoor: current.place.indoor,
          kind: design.kind,
          speed: design.speed,
          density: design.density,
          seconds: design.seconds,
        }),
      };
      environment.effect(tuned);
    },
    settled: (id) => jobs.get(id)?.ready,
  };
}
