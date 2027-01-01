import { device } from "./device.mjs";
import { videoReader } from "../../src/adapters/video/watch.mjs";
import { sceneCatalog } from "./scene-catalog.mjs";
import { publicationApi } from "./publications.mjs";
import { liveApi } from "./live.mjs";
import { communityApi } from "./community.mjs";
import { initialization } from "../../src/modules/initialization/plan.mjs";
import {
  requiredModels,
  modelSnapshot,
} from "../../src/modules/models/availability.mjs";
import { assetLibrary, assetIndex } from "./market.mjs";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadCode } from "./first-run.mjs";
import { workshopApi } from "./workshop.mjs";
import { checkpointApi } from "./checkpoint-api.mjs";
import { turnRepair } from "../../src/modules/world/turn-repair.mjs";
import { spatialAssets } from "../../src/modules/world/spatial-assets.mjs";
import {
  calibrateSpace,
  spatialRenderer,
} from "../../src/modules/world/spatial-review.mjs";
import { performerStore } from "../../src/modules/world/performer.mjs";
import { characterPackageApi } from "./character-package.mjs";
import { growthService } from "../../src/modules/growth/service.mjs";
import { growthApi } from "./growth.mjs";
import { furnitureService } from "../../src/modules/world/furniture.mjs";
import { continuousControl } from "../../src/application/conversation/continuous.mjs";
import { characterChoices } from "../../src/adapters/persistence/choices.mjs";
import { avatarCalibration } from "../../src/skills/avatar/calibrate.mjs";
import { calendarApi } from "./calendar.mjs";
import { calendarService } from "../../src/skills/time/calendar.mjs";
import { characterMemory } from "../../src/application/memory/service.mjs";
import { memoryApi } from "./memory.mjs";
import { systemLoop } from "../../src/application/conversation/system-loop.mjs";
import { interactionService } from "../../src/modules/world/interaction.mjs";
import { notebook } from "../../src/application/conversation/notebook.mjs";
import { notebookApi } from "./notebook.mjs";
import { dressingStore } from "../../src/modules/world/dressing.mjs";
import { stageKit } from "../../src/modules/world/stage-kit.mjs";
import { weatherStation } from "../../src/modules/world/weather.mjs";
import { worldService } from "../../src/modules/world/state.mjs";
import { sleepArt } from "../../src/modules/world/bedtime.mjs";
import { worldApi } from "./world.mjs";
import { actorStudio } from "../../src/application/conversation/studio.mjs";
import { studioApi } from "./studio.mjs";
import { musicLibrary } from "./music-library.mjs";
import { voiceInputApi } from "./voice-input.mjs";
import { characterVoice } from "./character-voice.mjs";
import { generalSettings } from "./general-settings.mjs";
import { portion } from "../../src/modules/world/inventory.mjs";
import { avatarApi } from "./avatars.mjs";
import { openProfiles } from "../../src/adapters/persistence/profiles.mjs";
import { profileApi } from "./profiles.mjs";
import { spaces, splitWorld } from "../../src/modules/world/dimensions.mjs";
import { dimensionApi } from "./dimensions.mjs";
import { interviewApi } from "./interview.mjs";
import { modelService } from "./llm-settings.mjs";
import { worldStore } from "../../src/adapters/persistence/worlds.mjs";
import { documentApi } from "./documents.mjs";

export function workbenchApi(file, env) {
  const store = openProfiles(file, () => worlds.now());
  assetIndex(store.db);
  const worlds = worldStore(store.db);
  const scenes = sceneCatalog(store.db, file, worlds);
  const space = spaces(store.db, scenes);
  const directory =
    env.SOULSTAGE_CHECKPOINT_DIR ||
    fileURLToPath(new URL("../../checkpoint/", import.meta.url));
  mkdirSync(directory, { recursive: true });
  const code = new DatabaseSync(join(directory, "code.sqlite"));
  const management = modelService(file, "management");
  const soul = management.secondary("soul", env);
  const reflex = soul.secondary("reflex");
  const voice = soul.secondary("speech");
  const music = soul.secondary("music");
  const evolution = management.secondary("evolution");
  const models = {
    management,
    image: management.secondary("image"),
    vision: management.secondary("vision"),
    audio: management.secondary("audio"),
    video: management.secondary("video"),
  };
  const sight = soul.secondary("sight"),
    hearing = soul.secondary("hearing"),
    watch = soul.secondary("watch");
  const services = {
    ...models,
    soul,
    reflex,
    speech: voice,
    music,
    sight,
    hearing,
    watch,
    evolution,
  };
  const availability = () => modelSnapshot(services);
  const ready = () =>
    requiredModels.every((slot) => services[slot].status().available);
  const growth = growthService(code, evolution, {
    now: worlds.now,
    dimension: space.mode,
    allowed: worlds.allowed,
    storage: store.db,
    objects(owner) {
      const items = store.db
        .prepare(
          "SELECT a.id,a.name FROM stage_art a JOIN stage_stock s ON a.id=s.art WHERE a.owner=? AND s.remaining>0",
        )
        .all(owner)
        .map((o) => ({ ...o, kind: "item" }));
      for (const row of store.db
        .prepare("SELECT layout FROM stage_layout WHERE owner=?")
        .all(owner)) {
        for (const o of JSON.parse(row.layout).objects ?? [])
          if (o.uid) items.push({ id: o.uid, name: o.name, kind: "furniture" });
      }
      return items;
    },
    assetExists: assetIndex(store.db),
    general: () => settings.values(),
    model: (slot) => ({ management, soul })[slot]?.client(),
    models: availability,
    ready: (need) =>
      availability()[need === "video" ? "watch" : need]?.available === true,
    search: management.search,
    soul: soul.client,
    profile: (id) => JSON.parse(store.read(id)),
    world: (id) => ({
      ...world.snapshot(id),
      feeling: store.affect(id),
      development: memory.outlook(id),
    }),
    onActivityEnd: (id, event) =>
      memory.experience(
        id,
        "和对方玩了「" +
          event.name +
          "」，共 " +
          event.count +
          " 手，" +
          ["", "对方赢了", "我赢了", "平局"][event.winner] +
          (event.op === "resign" ? "（认输）" : "") +
          "。",
      ),
    onStudy: (id, plan) =>
      memory.experience(
        id,
        "我自己选了「" + plan.topic + "」来学习，已经可以使用。" + plan.purpose,
      ),
  });
  loadCode(growth, directory);
  const initialize = initialization(growth, availability);
  const book = notebook(store.db, { now: worlds.now, rate: worlds.rate });
  const library = musicLibrary(store.db);
  const settings = generalSettings(store.db, (input) => {
    if (input.memoryMiB !== undefined) memory.enforce();
    if (input.memoryModel === 0) void memory.resume();
  });
  const continuous = continuousControl(store.db);
  const beds = sleepArt(store.db, models);
  const memory = characterMemory(store, {
    now: worlds.now,
    zone: () => world.environment.zone(),
    awakeSince: (id) =>
      worlds.shared.members?.find((m) => m.id === id)?.life?.awake,
    growth,
    napSpot: (id) => community.town.napSpot(id),
    onSleep: (id, spot) => {
      const s = growth.workshop.sessions.snapshot(id);
      if (s && !s.unavailable && !s.paused && !s.winner)
        growth.workshop.sessions.apply(id, 2, {
          op: "pause",
          revision: s.revision,
        });
      continuous.set(id, false);
      world.stopWalk(id);
      world.startRest(id, spot);
      if (space.mode(id) === "2d") return beds.prepare(id);
    },
    settings: settings.values,
    soul: soul.client,
  });

  const dressing = dressingStore(
    store.db,
    { ...models, sight },
    env.AVATAR_WORKER || process.env.AVATAR_WORKER,
    undefined,
    settings.values,
  );
  const kit = stageKit(store.db, { ...models, sight }, dressing);
  const station = weatherStation(store.db);
  const world = worldService(store.db, models, {
    worlds,
    calibrate: (id, loc, place, stage, fresh) =>
      calibrateSpace({
        assets: spatialAssets(world, dressing, id, loc, place, fresh),
        stage,
        manager: models.management.client(),
        vision: models.vision.client(),
        render: spatialRenderer(env.AVATAR_WORKER || process.env.AVATAR_WORKER),
      }),
    kit,
    station,
    growth,
    settings: settings.values,
    experience: memory.experience,
  });
  splitWorld(world, space, worlds);
  const looks = performerStore(store.db),
    lookJobs = new Map();
  world.prepareLook = (owner) => {
    if (lookJobs.has(owner)) return lookJobs.get(owner);
    const task = looks
      .generate(
        owner,
        kit.costume(owner),
        models,
        env.AVATAR_WORKER || process.env.AVATAR_WORKER,
        dressing,
        world.turns,
      )
      .finally(() => lookJobs.delete(owner));
    lookJobs.set(owner, task);
    return task;
  };
  world.furniture = furnitureService(
    models,
    world,
    undefined,
    settings.values,
    growth,
  );
  memory.resume();
  const calendar = calendarService(store, world);
  const running = new Map();
  const avatars = avatarApi(
    store.db,
    models,
    env.AVATAR_WORKER || process.env.AVATAR_WORKER,
    running,
    dressing,
    initialize,
  );

  const studio = actorStudio(
    store.db,
    { ...models, sight, hearing },
    env.AVATAR_WORKER || process.env.AVATAR_WORKER,
    {
      experience: memory.experience,
      settings: settings.values,
      growth,
      dressing,

      onWear: (id) => space.closet.changed(id),
    },
  );
  space.closet.bind(studio.store);
  world.selectedOutfit = studio.store.current;
  world.turns = turnRepair(
    store.db,
    world,
    dressing,
    models,
    env.AVATAR_WORKER || process.env.AVATAR_WORKER,
    settings.values,
  );
  const calibration = avatarCalibration(store.db, {
    turns: world.turns,
    dressing,
    studio,
    vision: models.vision,
    worker: env.AVATAR_WORKER || process.env.AVATAR_WORKER,
    settings: settings.values,
  });
  const interaction = interactionService(
    store.db,
    { ...models, sight },
    env.AVATAR_WORKER || process.env.AVATAR_WORKER,
    {
      location: world.flatLocation,
      portrait: dressing.portrait,
      costume: kit.costume,
      conditions: (id) => growth.workshop.runtime.view(id).conditions,
      onConsume(id, name, amount) {
        const kind = portion(name) ?? "snack";
        const title = (kind === "drink" ? "喝了" : "吃了") + name;
        if (!community.town.consumed(id, kind, title, amount))
          runtime.fire(
            id,
            "onLife",
            "character",
            {},
            { life: { kind, amount } },
          );
      },
    },
  );
  world.preparing = (owner) =>
    lookJobs.get(owner) ||
    world.turns.waiting(owner) ||
    world.pendingScene(owner) ||
    world.furniture.waiting(owner) ||
    interaction.waiting(owner);
  const runtime = growth.workshop.runtime;
  const system = systemLoop(
    world,
    management,
    interaction,
    studio,
    growth.workshop,
  );
  world.extensions = (owner, scene) => {
    runtime.pulse(owner, scene);
    return runtime.view(owner);
  };
  function tick(check = false) {
    editions.tick();
    for (const { id } of store.db
      .prepare(
        "SELECT id FROM profiles WHERE id IN (SELECT profile_id FROM character_voices WHERE confirmed=1)",
      )
      .all()) {
      try {
        const scene = {
          ...world.snapshot(id),
          items: space.mode(id) === "3d" ? [] : interaction.snapshot(id).items,
          asleep: memory.sleeping(id),
        };
        if (check) growth.workshop.recoverTicks(id, scene);
        runtime.pulse(id, scene);
      } catch (e) {
        console.warn("[addon-tick]", e.name);
      }
    }
  }
  setInterval(tick, 60000).unref();

  const voices = characterVoice(
    store,
    voice,
    running,
    (id) => {
      const plan = initialize("confirm", JSON.parse(store.read(id)));
      if (plan.room !== "home") world.move(id, plan.room);
      if (plan.idle !== "auto") world.idle(id, plan.idle);
      if (plan.bedroom) void beds.prepare(id);
      if (plan.views) void kit.prepare(id);
    },
    initialize,
  );
  const libraryAssets = assetLibrary({ store, file, voice, worlds }, growth);
  const screen = device({
    worlds,
    workshop: growth.workshop,
    search: management.search,
    watch: videoReader({ watch, sight }),
    ready,
    confirmed: (id) => store.confirmed(id),
  });
  const community = communityApi({
    onClockChange: book.rearm,
    continuous,
    settings: settings.values,
    manager: management.client,
    screen,
    library: libraryAssets,
    worlds,
    scenes,
    studio,
    voices,
    store,
    space,
    world,
    soul,
    memory,
    workshop: growth.workshop,
    policy: growth.policy,
    ready,
  });
  world.communityActive = community.town.active;
  const editions = publicationApi({
    store,
    worlds,
    workshop: growth.workshop,
    environment: world.environment,
    scenes,
    memory,
    soul: soul.client,
    management: management.client,
  });
  const handlers = [
    liveApi({ town: community.town, store, voices, worlds, growth, ready, env }),
    editions.api,
    screen.api,
    community,
    dimensionApi(store, space, growth, memory, worlds),
    characterPackageApi(store, file, voice, memory),
    workshopApi(growth, code, fetch, { store, worlds, library: libraryAssets }),
    checkpointApi(growth),
    growthApi(store, growth),
    evolution.api,
    library.api,
    notebookApi(book, store),
    calendarApi(calendar, store),
    memoryApi(memory, store, world),
    sight.api,
    hearing.api,
    voiceInputApi(hearing),
    watch.api,
    studioApi(studio, store, dressing),
    settings.api,
    worldApi(
      world,
      store,
      interaction,
      system,
      memory,
      calibration,
      beds,
      continuous,
      growth.workshop,
    ),
    models.image.api,
    models.vision.api,
    models.audio.api,
    models.video.api,
    voices.api,
    avatars,
    soul.api,
    reflex.api,
    voice.api,
    music.api,
    management.api,
    documentApi(() => (initialize().documents ? management.client() : null)),
    profileApi(store, () => (ready() ? soul.client() : null), {
      initialize,
      continuous,
      growth,
      models: availability,
      reflex: () =>
        reflex.disabled() ? null : (reflex.fastClient() ?? soul.fastClient()),
      voice: voices.client,
      screen,
      studio,
      system,
      storeChoices: characterChoices(store.db),
      notebook: book,
      calendar,
      calibration,
      memory,
      interaction,
      world,
      settings: settings.values,
      music: music.client,
      community: community.town,
      requireConfirmation: true,
      search: management.search,
      requestTrack: library.find,
    }),
    interviewApi(soul.client, initialize),
  ];
  const handle = (req, res, next) => {
    if (req.method === "GET" && req.url === "/api/setup") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      return res.end(
        JSON.stringify({
          required: requiredModels,
          models: availability(),
          ready: ready(),
          management: !!management.client(),
          evolution: !!evolution.client(),
        }),
      );
    }
    let i = 0;
    function run() {
      return i < handlers.length ? handlers[i++](req, res, run) : next();
    }
    return run();
  };
  handle.initialize = async () => {
    tick(true);
  };
  return handle;
}
