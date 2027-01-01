import { eventSchedule } from "../../src/modules/world/story-calendar.mjs";
import { perceive } from "../../src/modules/behavior/affect.mjs";
import { lifeExtensions } from "../../src/modules/workshop/life.mjs";
import { townLayout, buildTown } from "../../src/modules/world/town.mjs";
import { serveAudio } from "./audio.mjs";
import { community } from "../../src/modules/world/community.mjs";
export function communityApi({
  onClockChange,
  continuous,
  settings,
  scenes: catalog,
  worlds,
  library,
  studio,
  voices,
  store,
  space,
  world,
  soul,
  memory,
  workshop,
  manager,
  screen,
  policy,
  ready,
}) {
  const db = store.db;
  const scenes = catalog.all;
  function layout(members, house) {
    const g = catalog.town();
    return {
      ...townLayout(scenes(), members, g, house),
      version: catalog.revision(),
    };
  }
  const audio = new Map();
  const roster = db.prepare(`
    SELECT p.id, json_extract(p.document,'$.identity.name') AS name, f.family,
      (m.profile IS NOT NULL OR f.model IS NOT NULL) AS hasAvatar
    FROM profiles p JOIN character_voices v ON v.profile_id=p.id AND v.confirmed=1
    LEFT JOIN avatar_models m ON m.profile=p.id
    LEFT JOIN world_forms f ON f.owner=p.id
    LEFT JOIN native_profiles n ON n.profile=p.id
    WHERE n.save IS NULL OR n.save=?
    ORDER BY p.created DESC
  `);
  const profiles = () => roster.all(worlds.current().id);
  const privateDialogue = db.prepare(
    "SELECT created_at FROM messages WHERE profile_id=? AND role IN ('user','assistant') AND content_type='text' ORDER BY id DESC LIMIT 1",
  );
  const model = db.prepare(
    "SELECT version,entry,route FROM avatar_models WHERE profile=?",
  );
  const form = (id) => space.representation(id);
  const runtime = workshop.runtime;
  function appearance(id) {
    const view = space.describe(id);
    if (view.form === "2d")
      view.wearing = world.selectedOutfit(id)?.name ?? "原装";
    return { ...view, characterId: space.get(id)?.family };
  }
  const town = community({
    clock: worlds.now,
    lastPrivateDialogue: (id) => privateDialogue.get(id)?.created_at,
    mood: store.affect,
    environment: world.environment,
    manager,
    mediaTools: screen.mediaTools,
    recordRead: screen.recordRead,
    layout,
    townModel: catalog.town,
    db,
    worlds,
    profiles,
    form,
    scenes,
    location: (id) => space.localLocation(id),
    initial: (id) => space.arrive(id),
    onLeave: (id, live) => space.depart(id, live),
    onDepartHome: (id) => space.switchTo(id, "3d"),
    appearance,
    client: () => (ready() ? soul.client() : null),
    sleeping: (id) => memory.sleeping(id),
    lastRest: memory.lastRest,
    recordRest: memory.recordRest,
    cognition: memory.cognition,
    workload: memory.workload,
    continuous,
    settings,
    policy,
    ...lifeExtensions(runtime, world, memory),
    notify: (id, social) =>
      runtime
        .fire(
          id,
          "onSocial",
          "character",
          { dimension: "3d", location: social.place },
          { social },
        )
        .flatMap((r) => r.senses ?? []),
    remember: (id, text, event) =>
      memory.experience(id, text, event, worlds.current().id),
    character: (id) => JSON.parse(store.read(id)),
    onPublic(row) {
      if (
        workshop
          .available()
          .some(
            (m) => m.entry === "publication" && m.sections.includes(row.kind),
          )
      )
        worlds.publish(row);
    },
    onImpression(id, sensation, at) {
      store.saveAffect(id, perceive(store.affect(id), null, at, sensation));
    },
    tableModules: () => workshop.available(),
    extensions: (id) =>
      workshop
        .available(id)
        .filter(
          (m) =>
            m.entry === "extension" &&
            m.events.includes("invoke") &&
            m.scope !== "world" &&
            m.worlds?.includes("3d"),
        )
        .slice(0, 8)
        .map(({ id, name, usage }) => ({ id, name, usage })),
    invoke: (id, skill, query, h) =>
      runtime.invoke(id, skill, query, "character", {
        dimension: "3d",
        location: h.place.name,
        place: { objects: h.objects, indoor: h.place.indoor },
        weather: h.weather,
        clock: h.time,
      }),
  });
  space.connect(town);
  function contact(id, name) {
    const view = appearance(id);
    return {
      id,
      name,
      solid: !!space.get(id)?.has3,
      native: worlds.branch(id) === id,
      branch: worlds.branch(id),
      eligible: worlds.member(space.get(id)?.family),
      joinIssue: town.joinIssue(id),
      ...view,
      affect: store.affect(id),
      voice: !!voices.client({ id }),
      model: model.get(id),
      selected: studio.store.current(id),
      look:
        view.form === "2d"
          ? {
              ...world.kit?.view(id),
              stance: view.stance,
              idle: view.idle,
              ...(view.facing
                ? { facing: view.facing, destination: view.destination }
                : {}),
            }
          : undefined,
    };
  }
  world.companions = (id) =>
    town.companions(id).map((m) => ({ ...m, contact: contact(m.id, m.name) }));

  const api = async (req, res, next) => {
    const url = new URL(req.url, "http://localhost");
    const audioId = url.pathname.match(/^\/api\/community\/audio\/(\d+)$/)?.[1];
    if (
      url.pathname === "/api/community/presence" &&
      req.method === "POST" &&
      req.headers.origin === "http://" + req.headers.host
    ) {
      try {
        worlds.syncDeviceZone(req.headers["x-user-time-zone"]);
        const count = await town.checkIn();
        return send({ count });
      } catch (e) {
        console.warn("[offline-life]", e.name);
        return send({ error: "生活记录同步失败" }, 500);
      }
    }
    if (url.pathname !== "/api/community" && !audioId) return next();
    function send(data, status = 200, type = "application/json") {
      res.writeHead(status, {
        "Content-Type": type,
        "Cache-Control": "no-store",
      });
      res.end(type === "application/json" ? JSON.stringify(data) : data);
    }
    try {
      if (req.method === "GET") {
        if (url.searchParams.has("story")) {
          const entry = worlds
            .stories()
            .find((r) => r.id === url.searchParams.get("story"));
          if (!entry) return send({}, 404);
          const {
            premise,
            outline,
            chapterDays = 1,
            days,
            setting,
            calendar,
          } = entry.story;
          const schedule = eventSchedule(entry.story).map((e) => ({
            ...e,
            place: catalog.resolve(e.room)?.title ?? e.room,
          }));
          return send({
            premise,
            outline: outline ?? [],
            chapterDays,
            days,
            setting,
            calendar,
            schedule,
          });
        }
        if (url.searchParams.has("records")) {
          const actor = url.searchParams.get("records");
          if (
            Number(url.searchParams.get("save")) !== worlds.current().id ||
            !worlds.shared.members.some((m) => m.id === actor)
          )
            return send({}, 404);
          const before = url.searchParams.get("before");
          if (
            before !== null &&
            (!Number.isSafeInteger(Number(before)) || Number(before) < 1)
          )
            return send({}, 400);
          return send(
            worlds.history(actor, before === null ? undefined : Number(before)),
          );
        }
        if (url.searchParams.has("cities"))
          return send(await world.searchCities(url.searchParams.get("cities")));
        if (req.url === "/api/community")
          worlds.syncDeviceZone(req.headers["x-user-time-zone"]);
        const code = url.searchParams.get("scene"),
          id = url.searchParams.get("actor");
        if (audioId) {
          const row = town
            .snapshot()
            .events.find(
              (e) =>
                e.n === Number(audioId) &&
                e.kind === "speech" &&
                e.actor !== "user",
            );
          if (!row || !store.confirmed(row.actor)) return send({}, 404);
          const speak = voices.client({ id: row.actor });
          if (!speak) return send({}, 404);
          if (!audio.has(row.n)) {
            if (audio.size >= 16) audio.delete(audio.keys().next().value);
            audio.set(
              row.n,
              speak(row.text, AbortSignal.timeout(30000)).catch(() => {
                audio.delete(row.n);
                return null;
              }),
            );
          }
          const clip = await audio.get(row.n);
          if (!clip) return send({}, 502);
          return serveAudio(req, res, clip.bytes, clip.mime);
        }
        if (code === "@town")
          return send(buildTown(town.snapshot().map, scenes(), catalog.town()));
        if (code) {
          if (
            code.startsWith("home:") &&
            !town.snapshot().rooms.some((r) => r.id === code)
          )
            return send({}, 404);
          return send(town.scene(code));
        }
        if (id && store.confirmed(id)) {
          const model = space.closet.render(id);
          return send(model ? { model } : { portrait: true });
        }
      } else if (
        req.method === "POST" &&
        req.headers.origin === "http://" + req.headers.host &&
        req.headers["content-type"] === "application/json"
      ) {
        let body = "";
        req.setEncoding("utf8");
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 8192) return send({}, 413);
        }
        const c = JSON.parse(body);
        await town.settling();
        if (["table_open", "table_replace"].includes(c.op) && !ready())
          throw Error("请先配置灵魂的对话模型");
        if (c.save !== undefined && c.save !== worlds.current().id)
          throw Error("世界已切换，请刷新后重试");
        worlds.syncDeviceZone(req.headers["x-user-time-zone"]);
        if (c.op === "input" && typeof c.text === "string" && c.text.trim()) {
          if (c.channel === "world") await town.checkIn();
          else {
            const listener = worlds.shared.members.find(
              (m) => m.id === c.id && !m.trip,
            );
            if (listener && (!c.room || listener.room === c.room)) {
              const room = listener.room;
              await town.checkIn((m) => m.room === room && !m.trip);
            }
          }
        }
        if (c.op === "localWeather") {
          await world.followWeather(undefined, c.cityId, c.mode);
        } else if (c.op === "openSave" || c.op === "newSave") {
          if (profiles().some((p) => world.preparing?.(p.id)))
            throw Error("请先等待环境准备完成");
          if (c.op === "openSave" && !Number.isSafeInteger(c.saveId))
            throw Error("请选择世界存档");
          town.openSave(
            c.op === "openSave"
              ? { saveId: c.saveId }
              : { name: c.name, worldId: c.worldId },
          );
          audio.clear();
        } else if (c.op === "join" && worlds.pack().world.entry === "native") {
          const branch = worlds.branch(c.id);
          if (branch) town.dispatch(branch, c);
          else {
            if (c.createNative !== true)
              throw Error("该世界需新建独立原生身份");
            const key = await library.nativeBranch(c.id);
            try {
              town.dispatch(key, c);
            } catch (error) {
              store.remove(key);
              throw error;
            }
          }
        } else if (c.op === "representation") {
          if (
            !store.confirmed(c.id) ||
            !["2d", "3d"].includes(c.form) ||
            !(c.form === "2d" ? model.get(c.id) : space.get(c.id)?.has3)
          )
            throw Error("角色没有对应的动态形象");
          const member = town.snapshot().members.find((v) => v.id === c.id);
          if (
            !member ||
            member.state.pose.seated ||
            member.objects.some((o) => o.held && o.owner === c.id)
          )
            throw Error("请先起身并放下物品");
          space.form(c.id, c.form);
        } else town.dispatch(c.id, c);
        if (["timeRate", "openSave", "newSave"].includes(c.op))
          onClockChange?.();
      } else return send({}, 403);
      send({
        ...town.snapshot(),
        cameraProgram: workshop.camera(),
        contacts: profiles().map((p) => contact(p.id, p.name)),
        ready: ready(),
      });
    } catch (e) {
      send({ error: e.message }, 409);
    }
  };
  setInterval(() => {
    try {
      town.tick();
    } catch (e) {
      console.warn("[world]", e.message);
    }
  }, 1000).unref();
  return Object.assign(api, { town });
}
