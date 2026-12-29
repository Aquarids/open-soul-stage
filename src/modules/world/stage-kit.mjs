import { currentLook } from "../../adapters/persistence/creations.mjs";
import { normalWorldId } from "./world-pack.mjs";
import {
  activeWorldId,
  decorOwner,
} from "../../adapters/persistence/scene-ownership.mjs";
import { approvedSpace } from "./spatial-review.mjs";
import {
  mountedSize,
  project,
  samplePath,
  projectedHeight,
  bindRoad,
  moveMetric,
  refreshLayout,
} from "./spatial.mjs";
import { sceneProp, mountOf } from "./prop-geometry.mjs";
import { maxSceneObjects } from "./object-limits.mjs";
import { groundPlane, grounded } from "./ground.mjs";
import { packs } from "./approved-packs.mjs";
import { randomUUID } from "node:crypto";
import { drawPlate, png, reviewPlate } from "./plates.mjs";
import { registerSheet } from "./sheet.mjs";
export const directions = ["front", "right", "back", "left"];
const bound = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const shape = (
  name,
  index,
  x,
  y,
  height,
  motion,
  depth = "back",
  rate = 0,
) => ({ index, name, x, y, height, depth, motion, rate });
export function presets(type) {
  return type === "home"
    ? [
        shape("书桌", 0, 0.231, 0.818, 0.253, "still"),
        shape("台灯", 1, 0.22, 0.605, 0.162, "glow"),
        shape("绿植", 2, 0.077, 0.841, 0.297, "sway"),
        shape("圆凳", 3, 0.285, 0.882, 0.174, "still"),
      ]
    : [
        shape("乔木", 0, 0.175, 0.714, 0.69, "sway", "back", 0.58),
        shape("路灯", 1, 0.766, 0.72, 0.55, "glow", "back", 0.67),
        shape("长椅", 2, 0.253, 0.796, 0.202, "still", "back", 0.83),
        shape("花丛", 3, 0.9, 0.998, 0.26, "sway", "front", 1.36),
      ];
}
export function stageKit(db, models, dressing) {
  db.exec(`CREATE TABLE IF NOT EXISTS stage_plates(owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,binding TEXT NOT NULL,slot TEXT NOT NULL,id TEXT UNIQUE NOT NULL,info TEXT NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(owner,binding,slot));
 CREATE TABLE IF NOT EXISTS stage_layout(owner TEXT NOT NULL,location TEXT NOT NULL,layout TEXT NOT NULL,PRIMARY KEY(owner,location));
 CREATE TABLE IF NOT EXISTS stage_body(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,height_m REAL NOT NULL CHECK(height_m BETWEEN 0.6 AND 2.7));
 CREATE TABLE IF NOT EXISTS stage_heading(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,facing TEXT NOT NULL);`);
  db.exec(
    "CREATE TABLE IF NOT EXISTS furniture(id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL,location TEXT NOT NULL, info TEXT NOT NULL, bytes BLOB NOT NULL,review TEXT NOT NULL)",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS furniture_checks(id INTEGER PRIMARY KEY,owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,created INTEGER NOT NULL,operation TEXT NOT NULL,report TEXT NOT NULL)",
  );
  db.exec(
    "CREATE TRIGGER IF NOT EXISTS remove_private_layout AFTER DELETE ON profiles BEGIN DELETE FROM stage_layout WHERE owner=OLD.id OR owner LIKE 'save:%:'||OLD.id; DELETE FROM furniture WHERE owner=OLD.id OR owner LIKE 'save:%:'||OLD.id; END",
  );
  function recordFurniture(owner, operation, entry) {
    db.prepare(
      "INSERT INTO furniture_checks(owner,created,operation,report) VALUES(?,?,?,?)",
    ).run(owner, Date.now(), operation, JSON.stringify(entry));
    db.prepare(
      "DELETE FROM furniture_checks WHERE owner=? AND id NOT IN (SELECT id FROM furniture_checks WHERE owner=? ORDER BY id DESC LIMIT 100)",
    ).run(owner, owner);
  }
  const furnitureImage = (owner, id) =>
    db
      .prepare("SELECT bytes FROM furniture WHERE owner IN (?,?,?,?) AND id=?")
      .get(
        owner,
        activeWorldId(db),
        decorOwner(db, owner, "home"),
        decorOwner(db, owner, ""),
        id,
      )?.bytes;
  const asset = (row) => ({
    ...JSON.parse(row.info),
    index: 1000 + row.id,
    furnitureId: row.id,
  });
  function publishFurniture(owner, location, item, bytes, review, place, uid) {
    db.exec("SAVEPOINT add_furniture");
    try {
      const info = JSON.stringify(item);
      const id = Number(
        db
          .prepare(
            "INSERT INTO furniture(owner,location,info,bytes,review) VALUES(?,?,?,?,?)",
          )
          .run(decorOwner(db, owner, location), location, info, bytes, review)
          .lastInsertRowid,
      );
      const entry = asset({ info, id });
      if (place) {
        const state = read(owner, location);
        const objects = place.objects.slice(),
          i = uid ? objects.findIndex((o) => o.uid === uid) : objects.length;
        if (i < 0 || i >= maxSceneObjects) throw Error("布置已变化");
        objects[i] = {
          ...(objects[i]?.surface ? { surface: objects[i].surface } : {}),
          ...entry,
          uid: uid ?? randomUUID(),
          on: objects[i]?.on ?? true,
        };
        save(owner, location, {
          ...state,
          ...refreshLayout(
            place,
            place.spatial ? grounded(objects, place.ground) : objects,
          ),
          revision: place.revision + 1,
        });
      }
      db.exec("RELEASE add_furniture");
      return entry;
    } catch (e) {
      db.exec("ROLLBACK TO add_furniture; RELEASE add_furniture");
      throw e;
    }
  }
  const jobs = new Map();
  const row = (id, key, slot) =>
    db
      .prepare(
        "SELECT id,info FROM stage_plates WHERE owner=? AND binding=? AND slot=?",
      )
      .get(id, key, String(slot));
  const get = (id, key, slot) => {
    const r = row(id, key, slot);
    return r ? { id: r.id, ...JSON.parse(r.info) } : null;
  };
  const file = (owner, id) =>
    db
      .prepare("SELECT bytes FROM stage_plates WHERE owner=? AND id=?")
      .get(owner, id)?.bytes;
  async function publish(id, key, slot, bytes, review) {
    if (review?.ok !== true) throw Error("检视未通过");
    const frames =
      slot === "clean" ? [] : await registerSheet(bytes, slot !== "props");
    db.prepare("INSERT OR REPLACE INTO stage_plates VALUES(?,?,?,?,?,?)").run(
      id,
      key,
      String(slot),
      randomUUID(),
      JSON.stringify({ frames, review: review.reason }),
      bytes,
    );
  }
  const costume = (id) =>
    currentLook(db, id)?.id ??
    db.prepare("SELECT version FROM avatar_models WHERE profile=?").get(id)
      ?.version;
  function view(id, key = costume(id)) {
    const set = key && dressing?.read(id, key);
    const part = (s) => get(id, key, "layers/" + s);
    const turn = (n) => get(id, set?.adjustment?.suit ?? key, "layers/" + n);
    const sheets = key
      ? [get(id, set?.origin ?? key, 0), turn(1), turn(2)]
      : [];
    const rear = key ? part("rear") : null,
      profile = key ? part("profile") : null;
    const ready =
      [3, 4].includes(profile?.frames?.length) &&
      rear?.frames?.length === profile.frames.length &&
      sheets.length === 3 &&
      sheets.every(
        (s, i) =>
          s?.frames?.length === 9 || (i > 0 && s?.frames?.length === 12),
      );
    return {
      layered: !!set,
      whole: key ? part("whole")?.id : undefined,
      rear: ready ? { id: rear.id, frames: rear.frames } : null,
      profile: ready ? { id: profile.id, frames: profile.frames } : null,
      sheets: ready
        ? sheets.map(({ id, frames, widthChecked }) => ({
            id,
            frames,
            widthChecked,
          }))
        : [],
      facing: ready
        ? (db.prepare("SELECT facing FROM stage_heading WHERE owner=?").get(id)
            ?.facing ?? "front")
        : "front",
      viewJob: jobs.get(key) ?? null,
    };
  }
  function prepare(id, key = costume(id)) {
    if (!key || jobs.get(key)?.working) return;
    const existing = view(id, key);
    if (dressing?.read(id, key)?.adjustment) return;
    if (existing.layered && existing.whole && existing.rear) return;
    const job = { working: true, phase: "准备三视图" };
    jobs.set(key, job);
    return (async () => {
      const bytes = db
        .prepare(
          "SELECT reference FROM creations WHERE id=? AND owner=? AND status='ready'",
        )
        .get(key, id)?.reference;
      const source = bytes
        ? png(bytes)
        : db
            .prepare(
              "SELECT r.image FROM avatar_refs r JOIN avatar_workspace w ON r.profile=w.profile AND w.model_ref=r.id JOIN avatar_models m ON m.profile=r.profile WHERE r.profile=? AND m.version=?",
            )
            .get(id, key)?.image;
      if (!source) throw Error("当前模型缺少已确认的立绘");
      if (!row(id, key, 0)) {
        job.phase = "绘制三视图";
        const rig = db
          .prepare(
            "SELECT data FROM avatar_files WHERE profile=? AND path='dance.json'",
          )
          .get(id);
        const details = {
          tail: !!(rig && JSON.parse(Buffer.from(rig.data)).sprite.tail),
        };
        const bytes = await drawPlate(models, 0, source, details);
        const review = await reviewPlate(models, 0, bytes, source, details);
        await publish(id, key, 0, bytes, review);
      }
      const bundle = await dressing.build({
        owner: id,
        key,
        report: (phase) => {
          job.phase = phase;
        },
      });
      bundle.install();
      jobs.delete(key);
    })().catch((e) => {
      job.working = false;
      console.warn("[avatar-views]", id, job.phase, e.message.slice(0, 200));
      job.phase = /^(当前模型|原画|缺少|检视|服装|需要工作台)/.test(e.message)
        ? e.message
        : "三视图未完成，可重试";
    });
  }
  function face(id, direction) {
    if (!directions.includes(direction)) throw RangeError("未知朝向");
    if (direction !== "front" && !view(id).sheets.length)
      throw Error("请先准备当前穿搭的三视图");
    db.prepare("INSERT OR REPLACE INTO stage_heading VALUES(?,?)").run(
      id,
      direction,
    );
  }
  const save = (id, loc, state) =>
    db
      .prepare("INSERT OR REPLACE INTO stage_layout VALUES(?,?,?)")
      .run(decorOwner(db, id, loc), loc, JSON.stringify(state));
  function read(id, loc) {
    const row = db
      .prepare(
        "SELECT layout FROM stage_layout WHERE owner IN (?,?) AND location=? ORDER BY owner=? DESC LIMIT 1",
      )
      .get(
        decorOwner(db, id, loc),
        activeWorldId(db),
        loc,
        decorOwner(db, id, loc),
      );
    if (row) return JSON.parse(row.layout);
    if (loc === "home" && activeWorldId(db) === normalWorldId) {
      const library = stock("home");
      return {
        type: "home",
        base: "homeclean",
        library,
        objects: library.map((o) => ({
          ...o,
          uid: "home-" + o.index,
          on: true,
        })),
      };
    }
    return {};
  }
  function stock(type) {
    return presets(type).map((o) => ({
      ...o,
      asset: type + "props",
      src: packs[type][o.index].slice(0, 4),
      local: true,
    }));
  }
  function install(id, loc, type) {
    if (!Object.hasOwn(packs, type)) throw Error("场景素材不全");
    if (
      loc !== "home" &&
      !db
        .prepare("SELECT id FROM locations WHERE owner=? AND id=?")
        .get(activeWorldId(db), loc)
    )
      throw Error("场景不属于当前世界");
    const library = stock(type);
    save(id, loc, {
      type,
      base: type + "clean",
      library,
      objects: library.map((o) => ({ ...o, uid: randomUUID(), on: true })),
      revision: 1,
    });
  }
  function publishSpace(id, loc, place, result) {
    const data = read(id, loc);
    if (data.original || (data.revision ?? 0) !== place.revision)
      throw Error("检视期间布置发生变化");
    const calibrated = approvedSpace(place, result);
    save(id, loc, {
      ...data,
      ...calibrated,
      spatialAudit: result.log,
      revision: place.revision + 1,
    });
  }
  const heightFor = (id) =>
    db.prepare("SELECT height_m FROM stage_body WHERE owner=?").get(id)
      ?.height_m ?? 1.65;
  function decorate(id, loc, place) {
    const saved = read(id, loc);
    const original = (place.objects ?? []).map((o) =>
      sceneProp(o, place.indoor),
    );
    const defaults = saved.library ?? original;
    const library = [...defaults];
    for (const o of stock(place.indoor ? "home" : "park"))
      if (!defaults.some((d) => d.name === o.name))
        library.push({ ...o, index: -10 - o.index });
    library.push(
      ...db
        .prepare(
          "SELECT id,info FROM furniture WHERE owner IN (?,?) AND location=? ORDER BY id",
        )
        .all(decorOwner(db, id, loc), activeWorldId(db), loc)
        .map(asset),
    );
    const layout = {
      ...place,
      actorM: heightFor(id),
      defaultCount: defaults.length,
      library,
      objects: saved.objects ?? original,
      revision: saved.revision ?? 0,
      canRestore: !!saved.base,
      original: !!saved.original,
    };
    if (saved.original)
      return { ...layout, ground: groundPlane(layout), objects: original };
    if (saved.base) layout.plate = saved.base;
    if (saved.type === "home")
      Object.assign(layout, {
        walk: [0.36, 0.74],
        description: "客厅，窗前铺着地毯，右边是书架。",
      });
    if (saved.type === "park")
      Object.assign(layout, {
        walk: [0.12, 0.88],
        road: 0.665,
        layers: {
          sky: [[0.57, 0.043, 0.95, 0.296]],
          trees: [],
          water: [
            [0, 0.49],
            [1, 0.49],
            [1, 0.626],
            [0, 0.626],
          ],
        },
        description: "湖岸横向步道，远处是水面、群山和城市。",
      });
    if (saved.spatial)
      Object.assign(layout, {
        spatial: saved.spatial,
        ground: saved.ground,
        floor: saved.floor,
        height: saved.height,
      });
    if (layout.spatial) {
      const c = layout.spatial.camera;
      layout.spatial = { ...layout.spatial, actorM: layout.actorM };
      layout.ground = { ...layout.ground, camera: c };
      const actor = samplePath(layout.spatial, 0);
      layout.floor = actor.y;
      layout.height = actor.height;
      layout.objects = layout.objects.map((o) => {
        const m = o.metric;
        if (!m || o.support !== "floor") return o;
        const [x, y] = project(c, m.X, m.Z);
        const height = projectedHeight(c, m.X, m.Z, m.heightM) / m.contact;
        return {
          ...o,
          x,
          y: y + height * (1 - m.contact),
          contactY: y,
          height,
        };
      });
    }
    if (saved.spatialAudit) layout.spaceReviews = saved.spatialAudit.length - 1;
    layout.ground = groundPlane(layout);
    layout.objects = grounded(
      layout.objects.map((o) =>
        o.asset === "homeprops" && o.index % 10 === 0
          ? { ...o, surface: 0.84 }
          : { ...o, mount: mountOf(o) },
      ),
      layout.ground,
    );
    bindRoad(layout.objects, layout.road, layout.spatial?.camera);
    if (layout.spatial)
      for (const o of layout.objects) {
        if (o.support !== "floor") o.mounted = mountedSize(o, layout);
      }
    return layout;
  }
  function edit(id, loc, place, input) {
    const data = read(id, loc);
    if (input.revision !== undefined && input.revision !== place.revision)
      throw Error("布置已变化，请刷新");
    const op = input.op;
    if (op === "body-height") {
      const h = input.heightM;
      if (!Number.isFinite(h) || h < 0.6 || h > 2.7)
        throw RangeError("角色身高超出范围");
      db.prepare("INSERT OR REPLACE INTO stage_body VALUES(?,?)").run(id, h);
      return;
    }
    if (op === "original" && data.base) data.original = !data.original;
    else {
      if (data.original) throw Error("请先使用分层场景");
      const list = place.objects.map((x) => ({ ...x }));
      const obj = list.find((x) => x.uid === input.uid);
      if (op === "add") {
        const asset = place.library.find((x) => x.index === input.index);
        if (!asset || list.length >= maxSceneObjects)
          throw Error("物件不可用或数量已达上限");
        list.push({
          ...asset,
          x: bound(
            asset.x +
              (list.filter((o) => o.index === asset.index).length ? 0.09 : 0),
            0.03,
            0.97,
          ),
          ...(Number.isFinite(input.x)
            ? { x: bound(input.x, 0.01, 0.99) }
            : {}),
          ...(Number.isFinite(input.y) ? { y: bound(input.y, 0.06, 1) } : {}),
          uid: randomUUID(),
          on: true,
        });
      } else if (op === "reset")
        list.splice(
          0,
          list.length,
          ...place.library
            .slice(0, place.defaultCount)
            .map((o) => ({
              ...o,
              uid: data.type
                ? data.type + "-" + o.index
                : (o.uid ?? randomUUID()),
              on: true,
            })),
        );
      else if (!obj) throw Error("未找到该物件");
      else if (op === "remove") list.splice(list.indexOf(obj), 1);
      else if (op === "toggle" && obj.motion === "glow")
        obj.on = typeof input.on === "boolean" ? input.on : !obj.on;
      else if (
        op === "move" &&
        Number.isFinite(input.x) &&
        Number.isFinite(input.y)
      ) {
        const x = bound(input.x, 0.01, 0.99),
          y = bound(input.y, 0.06, 1);
        if (obj.asset === "homeprops" && obj.index % 10 === 0)
          for (const child of list) {
            if (
              child.motion === "glow" &&
              Math.abs(child.x - obj.x) < obj.height * 0.42 &&
              Math.abs(child.y - (obj.y - obj.height * 0.84)) < 0.05
            ) {
              child.x = bound(child.x + x - obj.x, 0, 1);
              child.y = bound(child.y + y - obj.y, 0.01, 1);
            }
          }
        Object.assign(obj, moveMetric(obj, place.ground, x, y));
      } else if (op === "size" && Number.isFinite(input.height)) {
        const h = bound(input.height, 0.05, 0.9);
        Object.assign(
          obj,
          moveMetric(
            obj,
            place.ground,
            obj.x,
            obj.metric ? obj.contactY + h * (1 - obj.metric.contact) : obj.y,
            h,
          ),
        );
      } else if (
        op === "depth" &&
        ["front", "back", "auto"].includes(input.depth)
      ) {
        obj.layerOverride = input.depth !== "auto";
        obj.depth = input.depth === "front" ? "front" : "back";
      } else throw RangeError("操作不适用于此物件");
      Object.assign(data, refreshLayout(place, grounded(list, place.ground)));
    }
    data.revision = place.revision + 1;
    save(id, loc, data);
  }
  return {
    publishSpace,
    recordFurniture,
    furnitureImage,
    publishFurniture,
    costume,
    file,
    view,
    prepare,
    publish,
    face,
    install,
    edit,
    decorate,
  };
}
