import { normalWorldId } from "../../modules/world/world-pack.mjs";
import { validZone } from "../../modules/world/clock.mjs";

const base = {
  id: normalWorldId,
  name: "Normal",
  worlds: ["2d", "3d"],
  world: {
    setting: "现代生活，遵循现实物理规律。",
    entry: "visitor",
    rules: [],
    blockedActions: [],
    disabledSkills: [],
    rooms: {},
  },
};
const spatialKeys = ["location", "target", "facing", "roomsState"];
const personalKeys = ["idle", "stance"];
const flatKeys = [
  ...personalKeys,
  "location",
  "destination",
  "route",
  "actorFoot",
  "viewer",
  "previous",
];
const selectFields = (data, keys) =>
  Object.fromEntries(Object.entries(data).filter(([k]) => keys.includes(k)));
export function flatState(value, resident = false) {
  const state = selectFields(value, resident ? personalKeys : flatKeys);
  if (state.viewer) state.viewer = { location: state.viewer.location };
  return state;
}
export function worldStore(db) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS user_timezone(id INTEGER PRIMARY KEY CHECK(id=1),zone TEXT NOT NULL)",
  );
  let deviceZone = db
    .prepare("SELECT zone FROM user_timezone WHERE id=1")
    .get()?.zone;
  const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  function syncDeviceZone(value) {
    if (value === deviceZone || !validZone(value)) return;
    db.prepare("INSERT OR REPLACE INTO user_timezone VALUES(1,?)").run(value);
    deviceZone = value;
  }
  db.exec(
    "CREATE TABLE IF NOT EXISTS native_profiles(save INTEGER NOT NULL,source TEXT NOT NULL,profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,UNIQUE(save,source))",
  );

  db.exec(
    "CREATE TABLE IF NOT EXISTS world_saves(id INTEGER PRIMARY KEY,world_id TEXT NOT NULL, name TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 0,local TEXT NOT NULL DEFAULT '{}');CREATE UNIQUE INDEX IF NOT EXISTS world_active ON world_saves(active) WHERE active=1;CREATE TABLE IF NOT EXISTS world_scene_links(id TEXT PRIMARY KEY,location TEXT NOT NULL UNIQUE);CREATE TABLE IF NOT EXISTS shared_world(id INTEGER PRIMARY KEY,body TEXT NOT NULL);",
  );
  db.prepare(
    "INSERT OR IGNORE INTO world_saves(id,world_id,name,active) VALUES(1,?,'初始世界',1)",
  ).run(normalWorldId);
  const current = db.prepare(
    "SELECT id,world_id worldId,name FROM world_saves WHERE active=1",
  );
  const read = db.prepare("SELECT body FROM shared_world WHERE id=?");
  const write = db.prepare("INSERT OR REPLACE INTO shared_world VALUES(?,?)");
  const loadShared = () =>
    JSON.parse(read.get(current.get().id)?.body ?? "null") ?? {
      running: false,
      period: 60,
      members: [],
      values: {},
      events: [],
      serial: 0,
      weather: "clear",
    };
  const shared = loadShared();
  const saveShared = () => write.run(current.get().id, JSON.stringify(shared));
  const installed = db.prepare(
    "select meta from market_assets where id=? and json_extract(meta,'$.type')='world'",
  );
  let cache;
  function pack(id = current.get().worldId) {
    const row = installed.get(id);
    if (row) {
      if (cache?.text !== row.meta)
        cache = { text: row.meta, data: JSON.parse(row.meta) };
      return cache.data;
    }
    if (id === normalWorldId) return base;
    throw Error("请先安装对应的世界包");
  }
  function context() {
    const { id: saveId, worldId, name: saveName } = current.get();
    const { name, world } = pack(worldId);
    const { setting, rules, entry, disabledSkills, blockedActions } = world;
    return {
      id: worldId,
      name,
      saveId,
      saveName,
      setting,
      rules,
      entry,
      disabledSkills,
      blockedActions,
    };
  }
  function list() {
    const packs = db
      .prepare(
        "select meta from market_assets where json_extract(meta,'$.type')='world'",
      )
      .all()
      .map((r) => JSON.parse(r.meta));
    if (!packs.some((p) => p.id === normalWorldId)) packs.unshift(base);
    return {
      current: context(),
      packs: packs.map(({ id, name, version }) => ({ id, name, version })),
      saves: db
        .prepare(
          "select id,world_id worldId,name,active from world_saves order by id",
        )
        .all(),
    };
  }
  function change({ saveId, worldId, name }, load) {
    const prev = current.get();
    if (saveId === prev.id) return;
    db.exec("SAVEPOINT change_world");
    try {
      if (!saveId) {
        const meta = pack(worldId);
        if (!meta.version) throw Error("请先到创意工坊安装世界包。");
        const label =
          name?.trim() || meta.name + " · " + (list().saves.length + 1);
        if (label.length > 60) throw Error("存档名最多 60 个字");
        saveId = Number(
          db
            .prepare("insert into world_saves(world_id,name) values(?,?)")
            .run(meta.id, label).lastInsertRowid,
        );
      }
      const next = db
        .prepare("select world_id,local from world_saves where id=?")
        .get(saveId);
      if (!next) throw Error("存档不存在");
      const target = pack(next.world_id);
      for (const dep of Object.keys(target.requires ?? {})) {
        const found = db
          .prepare("select meta from market_assets where id=?")
          .get(dep);
        if (!found || JSON.parse(found.meta).worldId !== target.id)
          throw Error("缺少世界场景，请补齐依赖：" + dep);
      }
      const prior = {},
        saved = JSON.parse(next.local);
      const space = db.prepare(
        "UPDATE world_forms SET state=?,mode=? WHERE owner=?",
      );
      for (const { owner, state, mode } of db
        .prepare("select owner,state,mode from world_forms")
        .all()) {
        const s = JSON.parse(state);
        prior[owner] = { space: selectFields(s, spatialKeys), mode };
        for (const k of spatialKeys) delete s[k];
        Object.assign(
          s,
          selectFields(
            saved[owner]?.space ?? { location: target.world.home },
            spatialKeys,
          ),
        );
        space.run(
          JSON.stringify(s),
          saved[owner]?.mode ?? (target.worlds.includes(mode) ? mode : "3d"),
          owner,
        );
      }
      for (const { owner, state } of db
        .prepare("select owner,state from surroundings")
        .all()) {
        const s = JSON.parse(state);
        prior[owner] ??= {};
        prior[owner].flat = flatState(
          s,
          shared.members.some((m) => m.id === owner),
        );
        const flat = saved[owner]?.flat ?? {
          location: "home",
          idle: "auto",
        };
        db.prepare("update surroundings set state=? where owner=?").run(
          JSON.stringify(flatState(flat)),
          owner,
        );
      }
      db.prepare("UPDATE world_saves SET active=0,local=? WHERE id=?").run(
        JSON.stringify(prior),
        prev.id,
      );
      db.prepare("UPDATE world_saves SET active=1 WHERE id=?").run(saveId);
      load();
      db.exec("RELEASE change_world");
    } catch (error) {
      db.exec("ROLLBACK TO change_world; RELEASE change_world");
      throw error;
    }
  }
  return {
    pack,
    flatState,
    shared,
    loadShared,
    saveShared,
    syncDeviceZone,
    deviceZone: () => deviceZone ?? systemZone,
    context,
    list,
    change,
    current: () => current.get(),
    id: () => current.get().worldId,
    allowed: (id) => !pack().world.disabledSkills?.includes(id),
    branch(id) {
      return db
        .prepare(
          "SELECT profile FROM native_profiles WHERE save=? AND (source=? OR profile=?)",
        )
        .get(current.get().id, id, id)?.profile;
    },
    member(family) {
      const { world } = pack();
      return (
        world.entry !== "strict" || world.allowedCharacters.includes(family)
      );
    },
    used: (id) =>
      !!db.prepare("select 1 from world_saves where world_id=?").get(id),
  };
}
