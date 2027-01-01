import { storyTime } from "../../modules/world/story-calendar.mjs";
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
  const rate = () => shared.timeline?.rate ?? 1;
  const now = () => {
    const wall = Date.now(),
      anchor = shared.timeline;
    return anchor ? anchor.at + (wall - anchor.wall) * anchor.rate : wall;
  };
  function setRate(value) {
    if (![1, 2, 5, 10, 30, 60].includes(value))
      throw Error("不支持的世界时间倍率");
    if (rate() === value) return;
    const wall = Date.now(),
      prior = shared.timeline;
    shared.timeline = {
      at: prior ? prior.at + (wall - prior.wall) * prior.rate : wall,
      wall,
      rate: value,
    };
    saveShared();
  }
  db.exec(`CREATE TABLE IF NOT EXISTS world_results(
 id INTEGER PRIMARY KEY,save INTEGER NOT NULL REFERENCES world_saves(id) ON DELETE CASCADE,
 actor TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,at INTEGER NOT NULL,kind TEXT NOT NULL,
 title TEXT NOT NULL,room TEXT NOT NULL,detail TEXT);
 CREATE INDEX IF NOT EXISTS results_by_member ON world_results(save,actor,id DESC);
 CREATE INDEX IF NOT EXISTS deliveries_by_member ON world_results(save,actor,id DESC) WHERE kind='submit_item';
 CREATE TABLE IF NOT EXISTS world_storage(
 save INTEGER NOT NULL REFERENCES world_saves(id) ON DELETE CASCADE,
 actor TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,body TEXT NOT NULL,
 PRIMARY KEY(save,actor))`);
  const insert = db.prepare(
    "INSERT INTO world_results(save,actor,at,kind,title,room,detail) VALUES(?,?,?,?,?,?,?)",
  );
  const recent = db.prepare(
    "SELECT at,kind,title,detail FROM world_results WHERE save=? AND actor=? AND (kind<>'progress' OR ?<>'') AND instr(title,?)>0 ORDER BY at DESC,id DESC LIMIT ?",
  );
  const itemHistory = db.prepare(
    "SELECT at,kind,title,detail FROM world_results WHERE save=? AND actor=? AND coalesce(json_extract(detail,'$.item.id'),json_extract(detail,'$.itemId'))=? ORDER BY id DESC LIMIT ?",
  );
  const deliveries = db.prepare(
    "SELECT at,title FROM world_results WHERE save=? AND actor=? AND kind='submit_item' ORDER BY id DESC LIMIT 4",
  );
  const past = db.prepare(
    "SELECT id,at,kind,title,detail FROM world_results WHERE save=? AND actor=? AND (at,id)<(coalesce((SELECT at FROM world_results WHERE id=? AND save=? AND actor=?),9007199254740991),?) ORDER BY at DESC,id DESC LIMIT 21",
  );
  function history(actor, before) {
    const rows = past.all(
      current.get().id,
      actor,
      before ?? null,
      current.get().id,
      actor,
      before ?? Number.MAX_SAFE_INTEGER,
    );
    const records = rows.slice(0, 20).map(({ detail, ...entry }) => {
      const data = JSON.parse(detail);
      const v = data?.item;
      return {
        ...entry,
        plan: data?.plan,
        itemId: v?.id ?? data?.itemId,
        item: v && {
          id: v.id,
          name: v.name,
          version: v.version,
          condition: v.condition,
          stage: v.stage,
          content: v.content,
        },
      };
    });
    return {
      records,
      before: rows.length > 20 ? records.at(-1).id : undefined,
    };
  }
  db.exec(`CREATE TABLE IF NOT EXISTS public_events(
    save INTEGER NOT NULL REFERENCES world_saves(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL, at INTEGER NOT NULL, actor TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,kind TEXT NOT NULL, text TEXT NOT NULL,
    PRIMARY KEY(save,seq));
    CREATE INDEX IF NOT EXISTS public_by_day ON public_events(save,at);
    CREATE TABLE IF NOT EXISTS private_counts(
      save INTEGER NOT NULL REFERENCES world_saves(id) ON DELETE CASCADE,
      actor TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,day TEXT NOT NULL,
      replies INTEGER NOT NULL,PRIMARY KEY(save,actor,day));
    CREATE INDEX IF NOT EXISTS results_by_day ON world_results(save,at);`);
  const savePublic = db.prepare(
    "INSERT OR IGNORE INTO public_events(save,seq,at,actor,name,kind,text) VALUES(?,?,?,?,?,?,?)",
  );
  const pending = [];
  function publish(row) {
    pending.push({
      stmt: savePublic,
      args: [
        row.saveId,
        row.n,
        row.at,
        row.kind === "environment" ? null : row.actor,
        row.name,
        row.kind,
        row.text,
      ],
    });
  }
  const storeAway = db.prepare(
    "INSERT OR REPLACE INTO world_storage(save,actor,body) VALUES(?,?,?)",
  );
  const readAway = db.prepare(
    "SELECT body FROM world_storage WHERE save=? AND actor=?",
  );
  const clearAway = db.prepare(
    "DELETE FROM world_storage WHERE save=? AND actor=?",
  );
  function archive(actor, value) {
    const args = [current.get().id, actor];
    if (value) args.push(JSON.stringify(value));
    pending.push({ stmt: value ? storeAway : clearAway, args });
  }
  const stored = (id) =>
    JSON.parse(readAway.get(current.get().id, id)?.body ?? "null");
  function recordResult(m, at, kind, title, detail) {
    pending.push({
      stmt: insert,
      args: [
        current.get().id,
        m.id,
        at,
        kind,
        title,
        m.room,
        detail ? JSON.stringify(detail) : null,
      ],
    });
  }
  function results(id, query = "", limit = 5, itemId) {
    const save = current.get().id;
    const rows = itemId
      ? itemHistory.all(save, id, itemId, limit)
      : recent.all(save, id, query, query, limit);
    return rows.map(({ at, kind, title, detail }) => ({
      at,
      kind,
      title,
      ...JSON.parse(detail),
    }));
  }
  function saveShared() {
    const id = current.get().id;
    const data = JSON.stringify(shared);
    if (!pending.length) return write.run(id, data);
    db.exec("SAVEPOINT save_actions");
    try {
      write.run(id, data);
      for (const { stmt, args } of pending) stmt.run(...args);
      db.exec("RELEASE save_actions");
      pending.length = 0;
    } catch (e) {
      db.exec("ROLLBACK TO save_actions; RELEASE save_actions");
      throw e;
    }
  }
  function settleAbsence(member, apply) {
    saveShared();
    const before = structuredClone({
      member,
      events: shared.events,
      serial: shared.serial,
      itemSerial: shared.itemSerial,
      values: shared.values,
      away: shared.away?.[member.id],
    });
    db.exec("SAVEPOINT offline_life");
    try {
      apply();
      saveShared();
      db.exec("RELEASE offline_life");
    } catch (error) {
      db.exec("ROLLBACK TO offline_life; RELEASE offline_life");
      pending.length = 0;
      for (const key of Object.keys(member)) delete member[key];
      Object.assign(member, before.member);
      shared.events = before.events;
      shared.serial = before.serial;
      shared.itemSerial = before.itemSerial;
      shared.values = before.values;
      shared.away[member.id] = before.away;
      throw error;
    }
  }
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
  let familyFor;
  function roleContext(owner) {
    const s = shared.narrative,
      script = s?.script;
    if (
      !script ||
      s.finished ||
      (!script.setting && !script.roles && !script.calendar)
    )
      return;
    const time = storyTime(
      s,
      now(),
      shared.timeZone ?? deviceZone ?? systemZone,
    );
    if (time.day < 1 || time.day > script.days) return;
    const calendar = {
      day: time.day,
      date: time.storyDate,
      weekday: time.weekday,
      holiday: time.holiday,
      time: time.time,
    };
    if (!owner || !script.roles || !shared.members.some((m) => m.id === owner))
      return { calendar };
    familyFor ??= db.prepare("SELECT family FROM world_forms WHERE owner=?");
    const cast = shared.members.flatMap((m) => {
      const role = script.roles[familyFor.get(m.id)?.family];
      return role ? [{ id: m.id, name: m.name, role }] : [];
    });
    return {
      calendar,
      role: cast.find((m) => m.id === owner)?.role,
      cast: cast.map(({ name, role }) => ({ name, role })),
    };
  }
  function context(owner) {
    const { id: saveId, worldId, name: saveName } = current.get();
    const { name, world } = pack(worldId);
    const { setting, rules, entry, disabledSkills, blockedActions } = world;
    const story = roleContext(owner);
    return {
      id: worldId,
      name,
      saveId,
      saveName,
      setting: story ? (shared.narrative.script.setting ?? setting) : setting,
      story,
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
    stories: () =>
      db
        .prepare(
          "select meta from market_assets where json_extract(meta,'$.type')='story' and json_extract(meta,'$.worldId')=? order by id",
        )
        .all(current.get().worldId)
        .map((r) => JSON.parse(r.meta)),
    flatState,
    shared,
    loadShared,
    now,
    rate,
    setRate,
    saveShared,
    settleAbsence,
    recordResult,
    publish,
    archive,
    stored,
    history,
    deliveries: (id) => deliveries.all(current.get().id, id),
    results,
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
