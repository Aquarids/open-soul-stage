import { resolveStyles, flatFixtures } from "./fixture-styles.mjs";
import { roomKey, roomKeys, roomNames } from "./interiors.mjs";
import {
  planObject,
  facingAt,
  sampleObject,
  ObjectStateError,
} from "./object-motion.mjs";
import { buildTown } from "./town.mjs";
import { spatialWardrobe, validateCloset } from "./spatial-wardrobe.mjs";
export const dimensions = ["2d", "3d"];
export function supported(row, defaults = ["2d"]) {
  const modes = row?.worlds ?? defaults;
  if (
    !Array.isArray(modes) ||
    !modes.length ||
    new Set(modes).size !== modes.length ||
    modes.some((m) => !dimensions.includes(m))
  )
    throw Error("呈现维度应为 2d 或 3d");
  return modes;
}
export function validateMesh(data) {
  if (
    !data ||
    !Array.isArray(data.parts) ||
    data.parts.length < 1 ||
    data.parts.length > 2600
  )
    throw Error("3D 模型为空或过大");
  for (const p of data.parts) {
    if (
      !Array.isArray(p) ||
      p.length !== 11 ||
      !["box", "ball", "cylinder", "cone", "hair", "glow"].includes(p[0]) ||
      !/^[a-f0-9]{6}$/i.test(p[1]) ||
      !p.slice(2, 10).every((n) => Number.isFinite(n) && Math.abs(n) <= 100) ||
      p.slice(5, 8).some((n) => n <= 0) ||
      typeof p[10] !== "string" ||
      p[10].length > 32
    )
      throw Error("3D 部件格式错误");
  }
  if (
    data.pivots &&
    Object.values(data.pivots).some(
      (x) => !Number.isFinite(x) || Math.abs(x) > 10,
    )
  )
    throw Error("无效关节");
  if (data.positions)
    for (const v of Object.values(data.positions))
      if (
        !Array.isArray(v) ||
        v.length !== 3 ||
        !v.every((n) => Number.isFinite(n) && Math.abs(n) < 50)
      )
        throw Error("3D 站位坐标错误");
  const env = data.environment;
  if (
    env?.description !== undefined &&
    (typeof env.description !== "string" || env.description.length > 130)
  )
    throw Error("地点介绍过长");
  if (env?.public && (!data.indoor || env.residence || env.parent))
    throw Error("公共室内空间不能作为私人住宅");
  if (
    env?.sign &&
    (!Array.isArray(env.sign.at) ||
      env.sign.at.length !== 3 ||
      !env.sign.at.every(Number.isFinite) ||
      !(
        env.sign.width > 0 &&
        env.sign.width <= 12 &&
        env.sign.height >= 0.3 &&
        env.sign.height <= 3
      ) ||
      !data.parts.some((p) => p[10] === env.sign.group))
  )
    throw Error("场景招牌格式无效");
  data = resolveStyles(data);
  if (data.objects?.length) {
    const vector = (p, n = 3) =>
      Array.isArray(p) && p.length === n && p.every(Number.isFinite);
    const bounds = (p) => vector(p, 4) && p[0] < p[2] && p[1] < p[3];
    const nav = data.navigation;
    if (
      !Array.isArray(data.objects) ||
      !vector(data.positions?.center) ||
      !bounds(nav?.bounds) ||
      !(nav.radius > 0 && nav.radius < 10) ||
      (nav.surfaces && !nav.surfaces.every((p) => vector(p, 5))) ||
      (nav.obstacles &&
        (!Array.isArray(nav.obstacles) ||
          nav.obstacles.length > 64 ||
          !nav.obstacles.every(bounds)))
    )
      throw Error("缺少可通行区域");
    const ids = new Set();
    const groups = new Set(data.parts.map((p) => p[10]));
    for (const o of data.objects) {
      const a = o.actions;
      if (
        !/^[a-zA-Z0-9_-]{1,64}$/.test(o.uid) ||
        typeof o.uid !== "string" ||
        o.uid in Object.prototype ||
        ids.has(o.uid) ||
        !groups.has(o.group) ||
        (o.label && !vector(o.label)) ||
        (o.offer !== undefined &&
          (typeof o.offer !== "string" ||
            !o.offer.trim() ||
            o.offer.length > 64 ||
            !o.actions?.includes("approach"))) ||
        (o.activity !== undefined &&
          (!o.actions?.includes("approach") ||
            !["read", "work", "exercise", "drink", "wash", "rest"].includes(
              o.activity?.kind,
            ) ||
            typeof o.activity.title !== "string" ||
            !o.activity.title.trim() ||
            o.activity.title.length > 36 ||
            !["finite", "open"].includes(o.activity.mode) ||
            Object.keys(o.activity).some(
              (k) => !["kind", "title", "mode"].includes(k),
            ))) ||
        typeof o.name !== "string" ||
        !Array.isArray(a) ||
        !a.every((k) =>
          [
            "approach",
            "sit",
            "stand",
            "pick_up",
            "drink",
            "put_down",
            "toggle",
          ].includes(k),
        ) ||
        !vector(o.approach) ||
        (o.bounds && !bounds(o.bounds)) ||
        (o.yaw != null && !Number.isFinite(o.yaw)) ||
        a.includes("sit") !== a.includes("stand") ||
        (a.includes("sit") && !vector(o.seat)) ||
        a.includes("pick_up") !== a.includes("put_down") ||
        (a.includes("pick_up") && !vector(o.position)) ||
        (a.includes("drink") &&
          (!a.includes("pick_up") ||
            !Number.isFinite(o.amount) ||
            o.amount < 0 ||
            !Number.isFinite(o.serving) ||
            o.serving <= 0)) ||
        (a.includes("toggle") &&
          (!vector(o.position) ||
            !vector(o.control) ||
            typeof o.on !== "boolean"))
      )
        throw Error("物件交互点或动作配置无效");
      ids.add(o.uid);
    }
  }
  if (data.interiors)
    for (const room of Object.values(data.interiors)) validateMesh(room);
  validateCloset(data.wardrobe, validateMesh);
  return data;
}
export function spaces(db, catalog) {
  db.exec(`CREATE TABLE IF NOT EXISTS wearable_links(owner TEXT REFERENCES profiles(id) ON DELETE CASCADE,package TEXT,version TEXT,binding TEXT,solid TEXT,PRIMARY KEY(owner,package));
CREATE TABLE IF NOT EXISTS world_forms(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,family TEXT NOT NULL,mode TEXT NOT NULL,model TEXT,state TEXT NOT NULL);`);
  const read = db.prepare(
    "select family,mode,state,model is not null as has3 from world_forms where owner=?",
  );
  const get = (id) => read.get(id);
  let town, flatLocation, behavior;
  const residency = (id) => town?.residency(id);
  function mode(id) {
    const stored = get(id)?.mode ?? "2d";
    if (catalog && !catalog.supports(stored)) return "3d";
    if (stored === "2d" && residency(id)?.atHome === false) return "3d";
    return stored;
  }
  const has2 = (id) =>
    !!db.prepare("select 1 from avatar_models where profile=?").get(id);
  const rooms = () =>
    (catalog?.all() ?? []).map((g) => ({
      id: g.code,
      name: roomNames[roomKey(g)] ?? g.title,
      room: roomKey(g),
    }));
  const geometry = (code) => (code ? (catalog?.resolve(code) ?? null) : null);
  const data = (id) => JSON.parse(get(id)?.state ?? "{}");
  const shared = (id) => town?.presence(id);
  function representation(id) {
    const row = get(id);
    return mode(id) === "3d" && row?.has3 && JSON.parse(row.state).form !== "2d"
      ? "3d"
      : "2d";
  }
  function describe(id) {
    const state = data(id),
      form = representation(id),
      member = residency(id);
    return {
      form,
      wearing: form === "3d" ? closet.catalog(id)?.wearing : undefined,
      skin: form === "3d" ? state.skinName : undefined,
      facing: member?.facing ?? state.facing,
      destination: member?.destination ?? state.target,
      ...behavior?.(
        id,
        member ? town.scene(member.room) : (geometry(state.location) ?? {}),
      ),
    };
  }
  function sharedRoom(id, live) {
    const now = live.now,
      state = live.state,
      pose = sampleObject(state, now);
    if (live.trip)
      return {
        state,
        pose,
        now,
        objects: [],
        scene: { title: "小镇", code: "@town", positions: {} },
      };
    const scene = town.scene(live.room),
      current = town.fixtures(id);
    const states = new Map(current.map((o) => [o.uid, o]));
    const objects = (scene.objects ?? []).map((o) => {
      const v = states.get(o.uid),
        own = v.owner === id;
      return {
        ...o,
        ...v,
        actions: v.actions.filter((a) => a !== "collect"),
        capacity: o.amount,
        held: !!v.held,
        occupied: !!v.occupied,
        position: own && v.held ? pose.position : o.position,
      };
    });
    return { scene, state, pose, objects, now };
  }
  function save(id, patch) {
    const s = { ...data(id), ...patch };
    db.prepare("update world_forms set state=? where owner=?").run(
      JSON.stringify(s),
      id,
    );
  }
  const closet = spatialWardrobe(db, data, save);
  function bindSkin(id, meta, model) {
    const row = get(id);
    if (!row || !meta.characterId || row.family !== meta.characterId)
      throw Error("该皮肤不属于这个角色。");
    const prior = data(id);
    const before = prior.skinId ?? meta.id;
    const saved = {
      ...prior.skinStates,
      [before]: { wearing: prior.wearing, adjustment: prior.adjustment },
    };
    const next = saved[meta.id] ?? {};
    const state = {
      ...prior,
      skinId: meta.id,
      skinName: meta.name,
      skinVersion: meta.version,
      rigId: meta.rigId,
      skinStates: saved,
      wearing: next.wearing,
      adjustment: next.adjustment,
    };
    if (row.mode === "3d") state.form = "3d";
    db.prepare("UPDATE world_forms SET model=?,state=? WHERE owner=?").run(
      JSON.stringify(model),
      JSON.stringify(state),
      id,
    );
  }
  function switchTo(id, next) {
    if (catalog && !catalog.supports(next))
      throw Error("当前世界不支持这个呈现维度");
    const member = residency(id);
    if (next === "2d" && member && !member.atHome)
      throw Error(member.name + "不在家中，无法切换到 2D 场景。");
    if (!member) ensureFree(id);

    if (
      !dimensions.includes(next) ||
      !(next === "2d" ? has2(id) : get(id)?.has3 || has2(id))
    )
      throw Error("请先安装并关联对应的角色包。");
    if (member && next === "2d" && representation(id) !== "2d") form(id, "2d");
    if (!member && next === "2d") leaveSeat(id);
    const key =
      !member && next === "3d" && mode(id) === "2d"
        ? flatLocation?.(id)
        : undefined;
    db.prepare(
      `INSERT INTO world_forms(owner,family,mode,model,state)
      VALUES(?, '', ?, null, '{"form":"2d"}')
      ON CONFLICT(owner) DO UPDATE SET
        mode=excluded.mode,
        state=CASE WHEN excluded.mode='2d' OR (world_forms.mode='2d' AND json_extract(world_forms.state,'$.form') IS NULL) THEN json_set(world_forms.state,'$.form','2d') ELSE world_forms.state END`,
    ).run(id, next);
    const match = key && rooms(id).find((r) => r.room === key);
    if (match) save(id, { location: match.id });
  }
  function form(id, choice) {
    ensureFree(id);
    if (
      choice === "2d" &&
      fixtures(id)?.objects.some(
        (o) => (!o.owner || o.owner === id) && (o.occupied || o.held),
      )
    )
      throw Error("请先起身并放下物品");
    if (mode(id) !== "3d" && !residency(id))
      throw Error("2D 世界仅支持 Live2D 形象。");
    if (
      !dimensions.includes(choice) ||
      !(choice === "2d" ? has2(id) : get(id)?.has3)
    )
      throw Error("未绑定该形象。");
    if (choice === "3d" && get(id)?.mode !== "3d") switchTo(id, "3d");
    save(id, { form: choice });
  }
  function fixtures(id, s = info(id), live = shared(id)) {
    if (live) return sharedRoom(id, live);
    if (s.mode !== "3d" || !s.location) return;
    const scene = geometry(s.location);
    if (!scene) return;
    if (!scene.objects?.length) return;
    const state = s.roomsState?.[s.location] ?? {
      pose: {
        position: scene.positions[s.target] ?? scene.positions.center,
        yaw: 0,
      },
      values: {},
    };
    const now = Date.now();
    const pose = sampleObject(state, now);
    const carrying = scene.objects.find((o) => pose.values[o.uid]?.held);
    const objects = scene.objects.map((o) => {
      const value = pose.values[o.uid] ?? {};
      const held = !!value.held,
        occupied = !!value.occupied;
      const amount = value.amount ?? o.amount;
      const actions = o.actions.filter((op) => {
        if (s.form === "2d" && !["approach", "toggle"].includes(op))
          return false;
        if (
          carrying &&
          (op === "toggle" || op === "pick_up" || (op === "drink" && !held))
        )
          return false;
        if (op === "stand") return occupied;
        if (op === "sit") return !occupied;
        if (op === "pick_up") return !held;
        if (op === "put_down") return held;
        if (op === "drink") return amount > 0;
        return true;
      });
      return {
        ...o,
        ...value,
        actions,
        amount,
        held,
        occupied,
        capacity: o.amount,
        position: held ? pose.position : o.position,
      };
    });
    return { scene, state, pose, objects, now };
  }
  function operate(id, cmd) {
    if (catalog?.blocked(cmd.op))
      throw new ObjectStateError("当前世界不支持这一行动");
    const s = info(id),
      room = fixtures(id, s);
    if (!room) throw new ObjectStateError("场景没有交互锚点");
    if (!["walk", "face"].includes(cmd.op)) {
      const o = room.objects.find(
        (v) => v.uid === cmd.uid || v.name === cmd.uid,
      );
      if (!o?.actions.includes(cmd.op))
        throw new ObjectStateError("物件状态或当前形象不支持这个动作");
      cmd = { ...cmd, uid: o.uid };
    }
    if (s.shared) {
      town.dispatch(
        id,
        cmd.op === "walk" || cmd.op === "face"
          ? cmd
          : { op: "use", target: cmd.uid, operation: cmd.op, on: cmd.on },
      );
      return town.presence(id).state.motion;
    }
    const next = planObject(room.scene, room.state, cmd, room.now);
    const facing = facingAt(next.pose.yaw);
    save(id, {
      roomsState: { ...s.roomsState, [s.location]: next },
      facing,
      target: cmd.target ?? cmd.uid ?? s.target,
    });
    return next.motion;
  }
  function ensureFree(id) {
    const room = fixtures(id);
    if (room?.state.motion?.end > room?.now) throw Error("请等待动作完成");
  }
  function leaveSeat(id) {
    const s = info(id),
      room = fixtures(id, s);
    if (!room) return;
    const values = structuredClone(room.state.values);
    const seat = room.objects.find((o) => o.occupied);
    for (const v of Object.values(values)) {
      if (v.occupied) v.occupied = false;
      if (v.held) v.held = false;
    }
    const pose = seat
      ? { position: seat.approach, yaw: seat.yaw ?? 0 }
      : room.state.pose;
    save(id, {
      roomsState: { ...s.roomsState, [s.location]: { pose, values } },
    });
  }
  function move(id, location) {
    if (catalog?.blocked("travel")) throw Error("当前世界不允许出行");
    ensureFree(id);
    if (!rooms(id).some((r) => r.id === location))
      throw Error("未添加这个 3D 场景");
    const live = town?.presence(id);
    if (live) {
      const target = town.roomFor(id, location);
      if (live.room !== target) town.dispatch(id, { op: "travel", target });
      return;
    }
    if (info(id).location !== location) leaveSeat(id);
    const prior = data(id).roomsState?.[location]?.pose;
    save(id, { location, target: prior?.seated ?? "center", facing: "front" });
  }
  function walk(id, target) {
    if (
      !shared(id) &&
      !["left", "right", "near", "far", "center", "window"].includes(target)
    )
      throw Error("位置不可达");
    if (fixtures(id))
      return operate(id, {
        op: "walk",
        target,
        facing: ["left", "right"].includes(target)
          ? target
          : ["far", "window"].includes(target)
            ? "back"
            : "front",
      });
    save(id, {
      target,
      facing: ["left", "right"].includes(target)
        ? target
        : ["far", "window"].includes(target)
          ? "back"
          : "front",
    });
  }
  function face(id, facing) {
    if (!["front", "back", "left", "right"].includes(facing))
      throw Error("朝向无效");
    if (fixtures(id)) return operate(id, { op: "face", facing });
    save(id, { facing });
  }
  function info(id, live = town?.presence(id)) {
    const row = get(id),
      state = data(id),
      locations = rooms(id);
    if (live) {
      const yaw = sampleObject(live.state, live.now).yaw;
      delete state.roomsState;
      Object.assign(state, {
        shared: {
          room: live.room,
          atHome: residency(id)?.atHome,
          gesture: live.gesture,
          impulse: live.impulse,
          name: live.name,
          nearby: live.nearby,
          notices: live.notices,
          crowd: live.crowd,
          passersby: live.passersby,
          bag: live.bag,
          life: live.life,
          travelTo: live.trip,
          recent: live.recent,
        },
        location: live.trip ? "@town" : live.code,
        target: live.target ?? "center",
        facing: facingAt(yaw),
      });
    }
    return {
      mode: mode(id),
      family: row?.family,
      characterId: row?.family || id,
      instanceId: id,
      two: has2(id),
      three: !!row?.has3,
      locations,
      ...state,
      ...behavior?.(
        id,
        live ? town.scene(live.room) : (geometry(state.location) ?? {}),
      ),
      location:
        live || locations.some((v) => v.id === state.location)
          ? state.location
          : locations[0]?.id,
      form: mode(id) === "3d" ? representation(id) : "2d",
    };
  }
  function snapshot(id, base) {
    const live = shared(id),
      s = info(id, live),
      r = s.locations.find((v) => v.id === s.location);
    const room = fixtures(id, s, live);
    const g = room?.scene ?? geometry(s.location);
    const wardrobe = s.form === "3d" ? closet.catalog(id) : null;
    return {
      dimension: "3d",
      fixtures: room?.objects,
      roomValues: live?.roomValues,
      anchors: live && !live.trip ? g?.positions : undefined,
      objectState: room ? { ...room.state, serverNow: room.now } : undefined,
      physical: room
        ? {
            position: room.pose.position,
            lying: !!room.pose.lying,
            seated: room.objects.find(
              (o) => (!o.owner || o.owner === id) && o.occupied,
            )?.uid,
            held: room.objects.find(
              (o) => (!o.owner || o.owner === id) && o.held,
            )?.uid,
            action: room.pose.op,
            interactingWith: room.pose.uid,
            yaw: room.pose.yaw,
          }
        : undefined,
      wearing: wardrobe?.wearing,
      wardrobe: wardrobe?.items,
      stance: s.stance ?? "auto",
      skinId:
        s.form === "3d"
          ? s.skinId
          : (s.defaultSkins?.["2d"] ?? s.characterId + ".original"),
      rigId: s.form === "3d" ? s.rigId : "live2d",
      characterId: s.characterId,
      instanceId: id,
      form: s.form,
      shared: s.shared
        ? { ...s.shared, standing: live.trip ? undefined : town.standing(id) }
        : undefined,
      ...base,
      sceneVersion: g?.version,
      location: s.location ?? "studio",
      place: {
        id: s.location ?? "studio",
        name: s.shared?.travelTo
          ? "小镇途中"
          : (s.shared?.name ?? r?.name ?? "3D 展台"),
        indoor: !!g?.indoor,
        walk: [0, 1],
        objects:
          room?.objects.map(
            ({
              uid,
              owner,
              name,
              actions,
              held,
              occupied,
              on,
              position,
              approach,
              amount,
              capacity,
              parent,
            }) => ({
              uid,
              owner,
              name,
              actions,
              held,
              occupied,
              on,
              position: position ?? approach,
              amount,
              capacity,
              parent: held ? undefined : parent,
            }),
          ) ?? [],
        windows: g?.positions?.window ? [{ x: 0.5 }] : [],
        weather: ["clear", "cloudy", "rain", "snow"],
      },
      locations: s.locations,
      facing: s.facing ?? "front",
      destination: s.target ?? "center",
      idle: s.idle ?? "auto",
      last: base.last,
      wakeAfter: base.wakeAfter,
      viewer: null,
      job: null,
    };
  }
  function render(id) {
    const s = info(id);
    if (!s.three && !s.two) throw Error("缺少形象");
    const room = s.shared?.travelTo
      ? buildTown(town.snapshot().map, catalog.all(), catalog.town())
      : s.shared
        ? town.scene(s.shared.room)
        : geometry(s.location);
    return {
      model: s.form === "3d" ? closet.render(id) : null,
      scene: room,
    };
  }
  return {
    residency,
    room(id) {
      const live = town?.presence(id);
      return (
        live?.homeRoom ??
        rooms(id).find((r) => r.id === data(id).location)?.room
      );
    },
    rest(id, spot) {
      if (town?.rest(id, spot)) return;
      const bed = rooms(id).find((r) => r.room === "bedroom");
      if (bed && get(id)) {
        const prior = data(id);
        save(id, {
          location: bed.id,
          target: "center",
          facing: "front",
          roomsState: {
            ...prior.roomsState,
            [bed.id]: {
              pose: { position: geometry(bed.id).positions.center, yaw: 0 },
              values: prior.roomsState?.[bed.id]?.values ?? {},
            },
          },
        });
      }
    },
    bindLocation(read, readBehavior) {
      flatLocation = read;
      behavior = readBehavior;
    },
    connect(value) {
      town = value;
    },
    arrive(id) {
      if (mode(id) === "2d") {
        const key = flatLocation?.(id);
        const room = rooms(id).find((r) => r.room === key);
        if (!get(id)) switchTo(id, "2d");
        return { location: room?.id };
      }
      ensureFree(id);
      const s = info(id),
        room = fixtures(id, s);
      return {
        location: s.location,
        pose: room?.state.pose,
        values: room?.state.values,
      };
    },
    depart(id, live) {
      const prior = data(id);
      const pose = live.state.pose;
      const position = pose.seated
        ? town.scene(live.room).objects.find((o) => o.uid === pose.seated)
            ?.approach
        : pose.position;
      save(id, {
        location: live.code,
        target: live.target ?? "center",
        roomsState: {
          ...prior.roomsState,
          [live.code]: {
            pose: { position: position ?? pose.position, yaw: pose.yaw },
            values: live.state.values,
          },
        },
      });
    },
    representation,
    describe,
    localLocation: (id) => data(id).location,
    mode,
    operate,
    ensureFree,
    closet,
    save,
    get,
    has2,
    info,
    move,
    walk,
    face,
    render,
    snapshot,
    switchTo,
    bindSkin,
    form,
  };
}
export function splitWorld(world, space, worlds) {
  const flatMove = world.move?.bind(world);
  space.bindLocation(world.flatLocation, world.behavior);
  world.bindResident(space.residency);
  const lightKey = (id, state) =>
    state.shared?.room ?? id + "/" + state.location;
  world.setLights = (id, off, key) => {
    const state = world.snapshot(id);
    if (!state.place.indoor || key !== lightKey(id, state))
      throw Error("房间已切换");
    const rooms = (worlds.shared.lightsOff ??= {});
    if (off) rooms[key] = true;
    else delete rooms[key];
    worlds.saveShared();
  };
  world.startRest = (id, spot) => {
    space.rest(id, spot);
    if (!space.residency(id) && flatMove && space.has2(id))
      flatMove(id, "bedroom");
  };

  world.realm = worlds.context;
  world.dimension = space.mode;
  world.operate = space.operate;
  world.form = (id) =>
    space.mode(id) === "3d" ? space.representation(id) : "2d";
  world.spatialWardrobe = (id) => space.closet.catalog(id);
  world.changeSpatialOutfit = (id, call) => {
    if (world.form(id) !== "3d") throw Error("人物形象已切换");
    return space.closet.change(id, call);
  };
  for (const key of [
    "view",
    "snapshot",
    "face",
    "walkTo",
    "stroll",
    "move",
    "preparing",
    "travel",
    "viewerMove",
    "edit",
    "rejoin",
    "stopWalk",
  ]) {
    const fn = world[key];
    if (typeof fn !== "function") continue;
    world[key] = (id, ...args) => {
      const spatial = space.mode(id) === "3d";
      const atHome = !spatial && space.residency(id)?.atHome;
      const indoorRoom = (key) => roomKeys.includes(key);
      const target = args[0];
      const home =
        key === "travel" && typeof target === "string"
          ? space.residency(id)
          : null;
      const inside = roomKeys.find(
        (k) =>
          k === target ||
          roomNames[k] === target ||
          (home &&
            (target ===
              (k === "home" ? "home:" + id : "home:" + id + ":" + k) ||
              target ===
                (k === "home"
                  ? home.name + "的家"
                  : home.name + "的家 · " + roomNames[k]))) ||
          (k === "home" && target === "家"),
      );
      if (
        (atHome || (!spatial && space.room(id))) &&
        ["move", "travel", "viewerMove"].includes(key)
      ) {
        const dest = space
          .info(id)
          .locations.find((r) =>
            inside ? r.room === inside : r.id === target || r.name === target,
          );
        if (!inside && !dest && atHome) throw Error("请先安装对应的小镇场景");
        if (dest) {
          if (!args[2]) {
            space.move(id, dest.id);
            if (inside && !atHome) flatMove(id, inside);
            else if (!atHome) space.switchTo(id, "3d");
          }
          return args[2]
            ? "地点已准备好"
            : space.info(id).shared?.travelTo
              ? "正在前往" + dest.name
              : "已到" + dest.name;
        }
      }
      if (key === "view" || key === "snapshot") {
        const live =
          spatial || atHome
            ? space.snapshot(id, world.sharedClock(id))
            : undefined;
        let state = spatial
          ? live
          : { ...fn.call(world, id, ...args), dimension: "2d", form: "2d" };
        if (atHome) {
          const {
            shared,
            physical,
            objectState,
            roomValues,
            anchors,
            fixtures,
            facing,
            destination,
            idle,
            stance,
          } = live;
          Object.assign(state, {
            shared,
            physical,
            objectState,
            roomValues,
            anchors,
            fixtures,
            facing,
            destination,
            idle,
            stance,
          });
          state.locations = state.locations.filter((r) => indoorRoom(r.id));
          state.outings = live.locations.filter(
            (r) => !r.room && r.id !== live.location,
          );
          state.place = flatFixtures(state.place, fixtures);
        } else if (
          !spatial &&
          space.room(id) &&
          state.location !== space.room(id)
        ) {
          flatMove(id, space.room(id));
          state = {
            ...fn.call(world, id, ...args),
            dimension: "2d",
            form: "2d",
          };
        }
        if (spatial) Object.assign(state, world.environment.view(state.place));
        if (state.place.indoor) {
          state.lightKey = lightKey(id, state);
          state.lightsOff = !!worlds.shared.lightsOff?.[state.lightKey];
        }
        state.realm = worlds.context(id);
        if (state.form === "2d") {
          const key = space.get(id)?.family || id;
          state.characterId = key;
          state.instanceId = id;
          state.rigId = "live2d";
          state.skinId =
            JSON.parse(space.get(id)?.state ?? "{}").defaultSkins?.["2d"] ??
            key + ".original";
          state.selected = world.selectedOutfit?.(id);
          state.wearing = state.selected?.name ?? "原装";
        }
        return state;
      }
      if (atHome && key === "edit" && target?.uid) {
        const state = world.snapshot(id);
        if (state.location !== target.location) throw Error("场景已切换");
        const obj = state.place.objects?.find((o) => o.uid === target.uid);
        if (obj?.style) {
          if (target.op === "toggle")
            return space.operate(id, {
              op: "toggle",
              uid: obj.uid,
              on: target.on,
            });
          args[0] = { ...target, uid: obj.style.slot };
        } else if (
          state.place.objects?.some((o) => o.style?.slot === target.uid)
        )
          throw Error("物件已更新，请刷新场景");
      }
      if (spatial || atHome) {
        if (key === "face") return space.face(id, args[0]);
        if (key === "walkTo") return space.walk(id, args[0]);
      }
      if (!spatial) return fn.call(world, id, ...args);
      if (key === "travel") {
        const dest = space
          .info(id)
          .locations.find(
            (r) =>
              r.id === args[0] ||
              r.name === args[0] ||
              (inside && r.room === inside),
          );
        if (!dest) throw Error("请先添加对应的 3D 场景");
        if (!args[2]) space.move(id, dest.id);
        return args[2]
          ? "地点已准备好"
          : space.info(id).shared?.travelTo
            ? "正在前往" + dest.name
            : "已到" + dest.name;
      }
      if (key === "stroll") return space.walk(id, args[0]);
      if (key === "move") return space.move(id, args[0]);
      if (["preparing", "stopWalk"].includes(key)) return false;
      throw Error("当前 3D 世界不支持该操作");
    };
  }
}
