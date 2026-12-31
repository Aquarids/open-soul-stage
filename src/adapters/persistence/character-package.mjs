import { validateTownPlan } from "../../modules/world/town.mjs";
import { checkRoutes } from "../../modules/world/npc-assets.mjs";
import { flatState } from "./worlds.mjs";
import { decorOwner } from "./scene-ownership.mjs";
import { validateMesh, spaces } from "../../modules/world/dimensions.mjs";
import { describeScene } from "../../modules/workshop/scene-info.mjs";
import { packModel } from "../../skills/avatar/model-package.mjs";
import { runtimeModel, starterFilter, starterAssets } from "./starter.mjs";
import { checkCharacterKit, checkSpatialAvatar } from "./character-kit.mjs";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createWriteStream, readSync, openSync, closeSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createGzip, createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import { validProfile } from "../../core/character/profile.mjs";

const format = "SoulStage/character/1";
const owners = {
  id: "profiles",
  profile_id: "messages character_bond character_affect character_voices",
  profile:
    "avatar_refs avatar_models avatar_attire avatar_workspace avatar_repairs avatar_feedback avatar_files",
  owner:
    "world_forms wearable_links extension_state memory_state memory_jobs memory_cards memory_links memory_social character_development character_choices reminders calendar_dates last_rest creations wardrobe avatar_calibration sleep_art locations surroundings stage_art stage_stock stage_presence stage_plates stage_heading stage_body furniture furniture_checks stage_layout dressing_pages dressing_sets dressing_drafts dressing_cache wardrobe_items",
};
const filters = new Map();
for (const [field, tables] of Object.entries(owners))
  for (const table of tables.split(" "))
    filters.set(table, { field, where: field + "=?" });
for (const [tables, where] of [
  [
    "message_audio",
    "message_id IN (SELECT id FROM messages WHERE profile_id=?)",
  ],
  [
    "avatar_materials avatar_mouths avatar_faces avatar_rear",
    "revision IN (SELECT id FROM avatar_refs WHERE profile=?)",
  ],
  [
    "creation_files outfit_plan garment_jobs",
    "id IN (SELECT id FROM creations WHERE owner=?)",
  ],
  [
    "scene_objects season_art scene_distance",
    "location IN (SELECT id FROM locations WHERE owner=?)",
  ],
])
  for (const table of tables.split(" ")) filters.set(table, { where });
const ids = {
  messages:
    "messages.id memory_social.message_id character_development.cursor message_audio.message_id character_choices.message_id character_bond.last_input memory_state.cursor memory_state.sleep_cursor memory_jobs.boundary memory_cards.source memory_cards.end_source last_rest.boundary",
  avatar_refs:
    "avatar_refs.id avatar_repairs.revision avatar_workspace.selected avatar_workspace.model_ref avatar_feedback.revision avatar_materials.revision avatar_mouths.revision avatar_faces.revision avatar_rear.revision",
  avatar_feedback: "avatar_feedback.id",
  memory_cards: "memory_cards.id memory_links.card",
  furniture: "furniture.id",
  furniture_checks: "furniture_checks.id",
};
const numeric = new Map(
  Object.entries(ids).flatMap(([t, keys]) =>
    keys.split(" ").map((k) => [k, t]),
  ),
);
const uuid = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/gi;
const keys = [
  "creations",
  "locations",
  "reminders",
  "stage_art",
  "stage_plates",
];
const columns = (db, t) => db.prepare("PRAGMA table_info(" + t + ")").all();
function requireValid(ok) {
  if (!ok) throw Error("invalid character package");
}
function frame(data) {
  const b = Buffer.from(JSON.stringify(data)),
    size = Buffer.alloc(4);
  size.writeUInt32BE(b.length);
  return Buffer.concat([size, b]);
}
const sceneTables = new Map([
  ["locations", "owner=? AND id=?"],
  ["scene_objects", "location=?"],
  ["season_art", "location=?"],
  ["scene_distance", "location=?"],
  ["stage_layout", "owner=? AND location=?"],
  ["furniture", "owner=? AND location=?"],
]);
const characterAsset = (t) => starterAssets.has(t) && !sceneTables.has(t);
function* records(db, owner, addon, location) {
  const scene = addon?.type === "scene";
  if (
    scene &&
    !db
      .prepare("SELECT 1 FROM locations WHERE owner=? AND id=?")
      .get(owner, location)
  )
    throw Error("请选择当前世界的场景。");

  const model = addon?.type === "character" ? runtimeModel(db, owner) : null;
  const filter = model ? starterFilter(db, owner, model.version) : null;
  const tables = [...filters.keys()].filter(
    (t) =>
      (scene ? sceneTables.has(t) : addon ? characterAsset(t) : true) &&
      columns(db, t).length,
  );
  const packageOwner = scene ? randomUUID() : owner;
  const placementOwner = scene ? decorOwner(db, owner, location) : null;

  const names = scene ? [packageOwner, location] : [owner];
  for (const t of keys)
    if (!scene && tables.includes(t))
      for (const row of db
        .prepare(
          "SELECT " + (filter ? "*" : "id") + " FROM " + t + " WHERE owner=?",
        )
        .iterate(owner))
        if (!filter || filter.select(t, row)) names.push(row.id);
  yield frame({
    format: scene ? "SoulStage/scene/1" : format,
    owner: packageOwner,
    names,
    addon: scene ? { ...addon, ...describeScene(db, location) } : addon,
  });
  let count = 0;
  if (model) {
    yield frame({ model });
    count++;
  }
  for (const table of tables) {
    const where = scene ? sceneTables.get(table) : filters.get(table).where;
    const sceneOwner =
      scene &&
      ["stage_layout", "furniture"].includes(table) &&
      db
        .prepare("select 1 from " + table + " where owner=? and location=?")
        .get(placementOwner, location)
        ? placementOwner
        : owner;

    for (const row of db
      .prepare("SELECT * FROM " + table + " WHERE " + where)
      .iterate(
        ...(scene
          ? where.startsWith("owner")
            ? [sceneOwner, location]
            : [location]
          : [owner]),
      )) {
      if (table === "surroundings")
        row.state = JSON.stringify(flatState(JSON.parse(row.state)));
      if (scene && Object.hasOwn(row, "owner")) row.owner = packageOwner;
      if (scene && table === "furniture") {
        row.review = "";
        const info = JSON.parse(row.info);
        delete info.brief;
        row.info = JSON.stringify(info);
      }
      if (scene && row.layout) {
        const layout = JSON.parse(row.layout);
        delete layout.actorM;
        if (layout.spatial) delete layout.spatial.actorM;
        for (const object of [
          ...(layout.objects ?? []),
          ...(layout.library ?? []),
        ]) {
          delete object.brief;
          delete object.review;
        }
        delete layout.createdIn;
        delete layout.spatialAudit;
        delete layout.omitted;
        row.layout = JSON.stringify(layout);
      }
      if (filter && !filter.select(table, row)) continue;
      for (const key of Object.keys(row))
        if (row[key] instanceof Uint8Array)
          row[key] = Buffer.from(row[key]).toString("base64");
      if (table === "character_voices") {
        const [provider] = JSON.parse(row.binding);
        row.binding = JSON.stringify([provider]);
        row.token = "";
      }
      if (filter && table === "creations") {
        const { id, owner, kind, name, clip, base } = row;
        yield frame([table, { id, owner, kind, name, clip, base }]);
      } else {
        if (filter && table === "character_voices") {
          delete row.token;
          delete row.take;
        }
        yield frame([table, row]);
      }
      count++;
    }
  }
  yield frame({ end: count });
}
export async function writePackage(
  file,
  owner,
  dest,
  { addon, location } = {},
) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("BEGIN");
    requireValid(
      addon?.type === "scene" ||
        db.prepare("SELECT 1 FROM profiles WHERE id=?").get(owner),
    );
    await pipeline(
      Readable.from(records(db, owner, addon, location)),
      createGzip({ level: 1 }),
      dest,
    );
  } finally {
    db.close();
  }
}
function readFrame(fd) {
  const head = Buffer.alloc(4);
  requireValid(readSync(fd, head) === 4);
  const n = head.readUInt32BE();
  requireValid(n > 0 && n < 192 * 1024 * 1024);
  const b = Buffer.allocUnsafe(n);
  for (let i = 0; i < n;) {
    const size = readSync(fd, b, i, n - i);
    requireValid(size > 0);
    i += size;
  }
  return JSON.parse(b.toString("utf8"));
}
async function install(db, fd, binding, onInstall, market) {
  const header = readFrame(fd);
  const scene = market && header.addon?.type === "scene";
  if (market) market.check(header.addon);
  if (market?.preview && ["world", "story"].includes(header.addon?.type)) {
    requireValid(
      header.format === "SoulStage/" + header.addon.type + "/1" &&
        readFrame(fd).end === 0 &&
        readSync(fd, Buffer.alloc(1)) === 0,
    );
    return header.addon;
  }
  if (
    market?.preview &&
    market.extra &&
    ["SoulStage/wearable/1", "SoulStage/collection/1"].includes(header.format)
  )
    return market.extra();
  const spatial = market && header.addon?.worlds?.[0] === "3d";
  if (spatial) validateMesh(header.geometry);
  if (spatial && !scene) checkSpatialAvatar(header.geometry);
  if (market && header.addon?.type === "skin") {
    requireValid(
      spatial &&
        header.format === "SoulStage/skin/1" &&
        readFrame(fd).end === 0 &&
        readSync(fd, Buffer.alloc(1)) === 0,
    );
    if (market.preview) return header.addon;
    const addon = header.addon;
    const dim = spaces(db);
    dim.bindSkin(market.attach, addon, header.geometry);
    return {
      id: market.attach,
      name: addon.name,
      message: "已关联皮肤「" + addon.name + "」。",
    };
  }
  if (spatial && scene) {
    requireValid(
      header.format === "SoulStage/scene/1" &&
        readFrame(fd).end === 0 &&
        readSync(fd, Buffer.alloc(1)) === 0,
    );
    if (header.addon.scene?.kind === "town") {
      const lots = header.geometry.town?.lots;
      requireValid(
        Array.isArray(lots) &&
          lots.length < 100 &&
          lots.every(
            (l) =>
              typeof l.id === "string" &&
              Array.isArray(l.gate) &&
              l.gate.length === 3 &&
              Array.isArray(l.link) &&
              l.link.length === 2 &&
              [l.x, l.z, ...l.gate, ...l.link].every(
                (v) => Number.isFinite(v) && Math.abs(v) < 1000,
              ),
          ),
      );
      validateTownPlan(header.geometry.town);
      checkRoutes(header.geometry.town, header.addon.requires);
    }
    if (market.preview) return header.addon;
    throw Error("三维场景已随世界加载");
  }
  requireValid(
    header.format === (scene ? "SoulStage/scene/1" : format) &&
      Array.isArray(header.names) &&
      header.names.length <= 100000,
  );
  let model, archive;
  if (header.addon?.type === "character" && !spatial) {
    model = readFrame(fd).model;
    requireValid(
      model?.files &&
        typeof model.portrait === "string" &&
        model.portrait.startsWith("data:image/") &&
        typeof model.version === "string" &&
        model.route === "fullbody",
    );
    archive = await packModel(model.entry, model.files);
  }
  const map = new Map(
    header.names.map((key) => {
      requireValid(
        typeof key === "string" &&
          key.length === 36 &&
          key.match(uuid)?.[0] === key,
      );
      return [key, randomUUID()];
    }),
  );
  if (scene) {
    requireValid(
      header.names.length === 2 && map.size === 2 && map.has(header.owner),
    );
    map.set(header.owner, header.addon.worldId);
    if (market.mount) {
      const found = db
        .prepare("select location from world_scene_links where id=?")
        .get(header.addon.id);
      if (found) map.set(header.names[1], found.location);
      else if (
        db
          .prepare("select 1 from locations where id=? and owner=?")
          .get(header.names[1], header.addon.worldId)
      ) {
        onInstall(header.addon.worldId, header.names[1]);
        return { id: header.names[1], name: header.addon.name };
      }
    }
  }
  const attach = market?.attach;
  if (attach) {
    const dim = spaces(db);
    const row = dim.get(attach);
    requireValid(
      !scene &&
        !!row?.family &&
        row.family === header.addon.family &&
        (spatial ? !row.has3 || market.replaceModel : !dim.has2(attach)),
    );
    map.set(header.owner, attach);
  }
  const location = scene ? map.get(header.names[1]) : null;
  const known = new Set(map.values());
  const owner = map.get(header.owner);
  requireValid(owner);
  const offset = {};
  for (const t of Object.keys(ids))
    if (columns(db, t).length)
      offset[t] = db.prepare("SELECT coalesce(max(id),0) n FROM " + t).get().n;
  const shift = (t, v) => {
    if (v == null || v === 0) return v;
    requireValid(
      Number.isSafeInteger(v) && v > 0 && Number.isSafeInteger(v + offset[t]),
    );
    return v + offset[t];
  };
  const prepared = new Map();
  let count = model ? 1 : 0,
    sceneName,
    profile;
  db.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys=ON");
  try {
    if (scene && market.mount) {
      db.prepare("delete from locations where id=? and owner=?").run(
        location,
        owner,
      );
      for (const t of ["stage_layout", "furniture"])
        db.prepare("delete from " + t + " where owner=? and location=?").run(
          owner,
          location,
        );
    }
    for (;;) {
      const next = readFrame(fd);
      if (!Array.isArray(next)) {
        requireValid(
          next.end === count &&
            (scene ? sceneName : profile) &&
            readSync(fd, Buffer.alloc(1)) === 0,
        );
        break;
      }
      const [table, row] = next,
        rule = filters.get(table);
      if (market)
        requireValid(
          scene
            ? sceneTables.has(table)
            : spatial
              ? ["profiles", "character_voices"].includes(table)
              : characterAsset(table),
        );
      requireValid(
        rule && row && typeof row === "object" && ++count <= 1000000,
      );
      if (!prepared.has(table)) {
        const cols = columns(db, table);
        requireValid(cols.length);
        const sql =
          "INSERT INTO " +
          table +
          "(" +
          cols.map((c) => c.name).join(",") +
          ") VALUES(" +
          cols.map(() => "?").join(",") +
          ")";
        prepared.set(table, { cols, stmt: db.prepare(sql) });
      }
      const { cols, stmt } = prepared.get(table);
      if (model && table === "creations") {
        requireValid(
          ["action", "expression"].includes(row.kind) &&
            row.clip &&
            row.base === model.version,
        );
        Object.assign(row, {
          status: "ready",
          description: row.name,
          created: 1,
          phase: "已收录",
          review: null,
          preview: null,
          entry: null,
          reference: null,
        });
      }
      if (model && table === "character_voices") {
        row.token = "";
        row.take = 0;
      }

      requireValid(Object.keys(row).length === cols.length);
      if (rule.field) requireValid(row[rule.field] === header.owner);
      for (const { name, type } of cols) {
        requireValid(Object.hasOwn(row, name));
        const value = row[name];
        if (value == null) continue;
        const sequence = numeric.get(table + "." + name);
        if (sequence) {
          row[name] = shift(sequence, value);
          continue;
        }
        if (type === "BLOB") {
          requireValid(typeof value === "string");
          row[name] = Buffer.from(value, "base64");
          continue;
        }
        if (
          typeof value === "string" &&
          value.length < 5000000 &&
          ![
            "content",
            "text",
            "document",
            "image",
            "source",
            "design",
            "brief",
            "steps",
            "patch",
            "sources",
          ].includes(name)
        )
          row[name] = value.replace(uuid, (key) => map.get(key) ?? key);
      }
      if (rule.field) row[rule.field] = owner;
      if (
        keys.includes(table) ||
        ["creation_files", "outfit_plan", "garment_jobs"].includes(table)
      )
        requireValid(known.has(row.id));
      if (scene) {
        if (table === "locations") {
          requireValid(row.id === location && !sceneName);
          const layout = JSON.parse(row.layout);
          requireValid(
            typeof row.name === "string" &&
              row.name.trim() &&
              Array.isArray(layout.weather) &&
              layout.weather.length &&
              Array.isArray(layout.walk) &&
              ["image/png", "image/jpeg", "image/webp"].includes(row.mime) &&
              row.image.length,
          );
          sceneName = row.name;
          let suffix = 1;
          const exists = db.prepare(
            "SELECT 1 FROM locations WHERE owner=? AND name=?",
          );
          while (exists.get(owner, sceneName))
            sceneName = row.name + " (" + ++suffix + ")";
          layout.name = row.name = sceneName;
          row.layout = JSON.stringify(layout);
        } else requireValid(row.location === location);
      }
      if (table === "profiles") {
        profile = JSON.parse(row.document);
        requireValid(validProfile(profile, header.owner));
        profile.id = owner;
        row.document = JSON.stringify(profile);
      }
      if (table === "messages" && row.content_type === "action")
        row.content = row.content.replace(uuid, (k) => map.get(k) ?? k);
      if (table === "memory_state") row.used = 0;
      if (table === "character_voices") {
        row.token = randomUUID();
        const [provider] = JSON.parse(row.binding);
        row.binding =
          binding && JSON.parse(binding)[0] === provider
            ? binding
            : JSON.stringify([provider, null]);
      }
      if (table === "stage_layout") {
        const layout = JSON.parse(row.layout);
        for (const o of [...(layout.objects ?? []), ...(layout.library ?? [])])
          if (o.furnitureId) {
            o.furnitureId = shift("furniture", o.furnitureId);
            o.index = 1000 + o.furnitureId;
          }
        row.layout = JSON.stringify(layout);
      }
      if (table === "furniture_checks") {
        const info = JSON.parse(row.report);
        if (info.asset) info.asset = shift("furniture", info.asset);
        row.report = JSON.stringify(info);
      }
      if (table === "surroundings") {
        const st = flatState(JSON.parse(row.state));
        delete st.route;
        row.state = JSON.stringify(st);
      }
      if (table === "creations" && ["working", "queued"].includes(row.status)) {
        row.status = "failed";
        row.phase = "原制作任务未完成";
      }
      if (table === "outfit_plan" && row.source_id)
        requireValid(known.has(row.source_id));
      if (
        table === "scene_objects" ||
        table === "season_art" ||
        table === "scene_distance"
      )
        requireValid(known.has(row.location));
      if (attach && ["profiles", "character_voices"].includes(table)) continue;
      if (table === "world_forms" && row.model)
        validateMesh(JSON.parse(row.model));
      stmt.run(...cols.map((c) => row[c.name]));
    }
    if (model) {
      const { version, route, entry, portrait, appearance, files } = model;
      const revision = db
        .prepare(
          "INSERT INTO avatar_refs(profile,brief,design,note,image,approved) VALUES(?,'','','',?,1)",
        )
        .run(owner, portrait).lastInsertRowid;
      db.prepare(
        "INSERT INTO avatar_workspace(profile,panel,selected,model_ref) VALUES(?,'live',?,?)",
      ).run(owner, revision, revision);
      db.prepare(
        "INSERT INTO avatar_models(profile,version,route,entry,zip) VALUES(?,?,?,?,?)",
      ).run(owner, version, route, entry, archive);
      if (appearance)
        db.prepare(
          "INSERT INTO avatar_attire(profile,version,appearance) VALUES(?,?,?)",
        ).run(owner, version, appearance);
      const add = db.prepare(
        "INSERT INTO avatar_files(profile,path,data) VALUES(?,?,?)",
      );
      for (const [name, bytes] of Object.entries(files))
        add.run(owner, name, Buffer.from(bytes, "base64"));
    }
    if (market && !scene && (header.addon.characterId || header.addon.family)) {
      spaces(db);
      const family = header.addon.characterId ?? header.addon.family;
      requireValid(
        typeof family === "string" && /^[a-z0-9.-]{1,96}$/.test(family),
      );
      if (!attach)
        db.prepare("INSERT INTO world_forms VALUES(?,?,?,?,?)").run(
          owner,
          family,
          spatial ? "3d" : "2d",
          spatial ? JSON.stringify(header.geometry) : null,
          JSON.stringify({ defaultSkins: header.addon.defaultSkins ?? {} }),
        );
      else if (spatial)
        db.prepare("UPDATE world_forms SET model=? WHERE owner=?").run(
          JSON.stringify(header.geometry),
          owner,
        );
    }
    if (header.addon?.type === "character") {
      checkCharacterKit(db, owner, spatial);
      requireValid(!db.prepare("PRAGMA foreign_key_check").get());
    }
    if (market?.preview) {
      const result = scene
        ? { ...header.addon, ...describeScene(db, location) }
        : header.addon;
      db.exec("ROLLBACK");
      return result;
    }
    onInstall?.(owner, location);
    requireValid(!db.prepare("PRAGMA foreign_key_check").get());
    db.exec("COMMIT");
    return {
      id: location ?? owner,
      name: sceneName ?? profile.identity.name,
      rows: count,
    };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export async function readPackage(
  db,
  stream,
  binding,
  root = "tmp",
  onInstall,
  market,
) {
  await mkdir(root, { recursive: true });
  const dir = await mkdtemp(root + "/character-"),
    name = dir + "/records";
  try {
    let size = 0;
    const budget = new Transform({
      transform(chunk, _, cb) {
        size += chunk.length;
        cb(size > 4 * 1024 ** 3 ? Error("角色包过大") : null, chunk);
      },
    });
    await pipeline(
      stream,
      createGunzip(),
      budget,
      createWriteStream(name, { flags: "wx", mode: 0o600 }),
    );
    const fd = openSync(name, "r");
    try {
      return await install(db, fd, binding, onInstall, market);
    } finally {
      closeSync(fd);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
