import { storyDefinition } from "../../src/modules/world/story.mjs";
import {
  worldDefinition,
  packageTypeMatches,
} from "../../src/modules/world/world-pack.mjs";
import {
  exportLook,
  readResource,
  applyResources,
  wearableTypes,
} from "../../src/adapters/persistence/wearable.mjs";
import { supported, spaces } from "../../src/modules/world/dimensions.mjs";
import { describeScene } from "../../src/modules/workshop/scene-info.mjs";
import {
  createReadStream,
  createWriteStream,
  renameSync,
  unlinkSync,
} from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import {
  readPackage,
  writePackage,
} from "../../src/adapters/persistence/character-package.mjs";
import {
  validId,
  validVersion,
  compareVersions,
} from "../../src/modules/workshop/registry.mjs";

function metadata(value, expected) {
  const { type, id, version, name, description = "" } = value ?? {};
  if (
    ![
      "scene",
      "world",
      "story",
      "character",
      "skin",
      ...wearableTypes,
    ].includes(type) ||
    !validId(id) ||
    !packageTypeMatches(id, type) ||
    !validVersion(version) ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 80 ||
    typeof description !== "string" ||
    description.length > 300
  )
    throw Error(
      "请选择工坊导出的世界、角色或场景包，检查类型、ID、名称和版本。",
    );
  if (
    expected &&
    ["type", "id", "version", "name"].some((k) => value[k] !== expected[k])
  )
    throw Error("资源包与目录中的类型、ID、名称或版本不一致。");
  const worlds = supported(value);
  if (
    type === "scene" &&
    (!packageTypeMatches(value.worldId, "world") ||
      (expected && value.worldId !== expected.worldId))
  )
    throw Error("场景所属世界与清单不一致。");
  if (type === "story") {
    const story = storyDefinition(value);
    const { worldId, requires } = value;
    if (
      expected &&
      (expected.worldId !== worldId ||
        JSON.stringify(expected.requires) !== JSON.stringify(requires) ||
        JSON.stringify(expected.worlds) !== JSON.stringify(worlds))
    )
      throw Error("故事依赖与目录不一致。");
    return {
      type,
      id,
      name,
      description,
      version,
      worlds,
      worldId,
      requires,
      story,
    };
  }
  if (type === "world") {
    const world = worldDefinition(value);
    const requires = value.requires;
    if (
      Object.values(requires).some((v) => !validVersion(v)) ||
      (expected &&
        (JSON.stringify(expected.requires) !== JSON.stringify(requires) ||
          JSON.stringify(worldDefinition(expected)) !== JSON.stringify(world) ||
          JSON.stringify(worlds) !== JSON.stringify(expected.worlds)))
    )
      throw Error("世界依赖或规则与清单不一致。");
    return { type, id, name, description, version, worlds, world, requires };
  }
  if (
    type === "skin" &&
    (!validId(value.characterId) ||
      !validId(value.rigId) ||
      worlds[0] !== "3d" ||
      value.renderer !== "three" ||
      (expected &&
        ["characterId", "rigId", "renderer"].some(
          (k) => expected[k] !== undefined && expected[k] !== value[k],
        )))
  )
    throw Error("皮肤所属角色、骨架或渲染器不匹配。");
  if (
    type === "character" &&
    (value.characterId !== id ||
      value.family !== id ||
      !validId(value.defaultSkins?.[worlds[0]]) ||
      (expected?.defaultSkins &&
        expected.defaultSkins[worlds[0]] !== value.defaultSkins[worlds[0]]))
  )
    throw Error("角色 ID 或初始皮肤不匹配。");
  if (
    (!wearableTypes.includes(type) && worlds.length !== 1) ||
    (expected?.worlds && worlds[0] !== expected.worlds[0])
  )
    throw Error("世界类型与清单不符");
  if (
    wearableTypes.includes(type) &&
    (!validId(value.characterId) ||
      (expected?.characterId && value.characterId !== expected.characterId))
  )
    throw Error("资源包角色标识不匹配");
  return {
    ...(wearableTypes.includes(type)
      ? {
          characterId: value.characterId,
          requires: value.requires,
          variants: value.variants,
        }
      : {}),
    worlds,
    ...(type === "skin"
      ? {
          characterId: value.characterId,
          rigId: value.rigId,
          renderer: value.renderer,
        }
      : {}),
    ...(type === "character"
      ? { characterId: id, defaultSkins: value.defaultSkins }
      : {}),
    ...(value.family ? { family: value.family } : {}),
    type,
    id,
    version,
    name,
    description,
    ...(type === "scene"
      ? { worldId: value.worldId, scene: value.scene, requires: value.requires }
      : {}),
  };
}

export function assetIndex(db) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS market_assets(id TEXT PRIMARY KEY,meta TEXT NOT NULL,filename TEXT NOT NULL)",
  );
  const read = db.prepare("SELECT * FROM market_assets WHERE id=?");
  return (id) => read.get(id);
}
export function assetLibrary({ store, file, voice, worlds }, growth) {
  const db = store.db,
    root = join(dirname(file), "workshop-assets"),
    find = assetIndex(db);
  function info() {
    const profiles = db
      .prepare(
        "SELECT id,json_extract(document,'$.identity.name') name FROM profiles ORDER BY created DESC",
      )
      .all();
    const dim = spaces(db);
    const outfits = profiles.flatMap(({ id }) => {
      if (!dim.get(id)?.family) return [];
      const rows = db
        .prepare(
          "SELECT c.id,c.name,c.owner FROM creations c JOIN avatar_models m ON c.owner=m.profile AND m.version=c.base WHERE c.owner=? AND c.status='ready' AND c.kind='outfit'",
        )
        .all(id);
      if (dim.get(id).has3)
        for (const v of dim.closet.catalog(id).items)
          if (v.name !== "原装")
            rows.push({ owner: id, name: v.name, id: "3d:" + v.name });
      return rows;
    });
    return {
      universe: worlds.list(),
      assets: db
        .prepare("SELECT meta FROM market_assets ORDER BY rowid DESC")
        .all()
        .map((row) => {
          const { story, ...meta } = JSON.parse(row.meta);
          return meta;
        }),
      outfits,
      profiles: profiles.map((p) => ({
        ...p,
        characterId: dim.get(p.id)?.family,
      })),
      scenes: db
        .prepare(
          "SELECT id,owner,name FROM locations WHERE owner=? AND id NOT IN (SELECT location FROM world_scene_links) ORDER BY name",
        )
        .all(worlds.id())
        .map((row) => ({ ...row, ...describeScene(db, row.id) })),
    };
  }
  function current(id) {
    const row = find(id);
    if (!row) throw Error("请先安装资源包。");
    return { ...JSON.parse(row.meta), path: join(root, row.filename) };
  }
  async function mountScene(meta, path, refresh = false) {
    if (meta.type !== "scene" || meta.worlds[0] !== "2d") return;
    if (
      !refresh &&
      db
        .prepare(
          "select 1 from world_scene_links s join locations l on l.id=s.location where s.id=? and l.owner=?",
        )
        .get(meta.id, meta.worldId)
    )
      return;
    await readPackage(
      db,
      createReadStream(path),
      null,
      root,
      (_world, location) => {
        db.prepare(
          "insert or replace into world_scene_links(id,location) values(?,?)",
        ).run(meta.id, location);
      },
      { check: (v) => metadata(v, meta), mount: true },
    );
  }
  async function install(input, expected) {
    await mkdir(root, { recursive: true });
    const filename = randomUUID(),
      temp = join(root, filename + ".part");
    try {
      await pipeline(
        input,
        async function* (chunks) {
          let n = 0;
          for await (const chunk of chunks) {
            n += chunk.length;
            if (n > 2 * 1024 ** 3) throw Error("资源包超过 2 GB。");
            yield chunk;
          }
        },
        createWriteStream(temp, { flags: "wx" }),
      );
      const meta = metadata(
        wearableTypes.includes(expected?.type)
          ? readResource(temp, (v) => metadata(v, expected)).meta
          : await readPackage(db, createReadStream(temp), null, root, null, {
              preview: true,
              extra: () =>
                readResource(temp, (v) => metadata(v, expected)).meta,
              check: (v) => metadata(v, expected),
            }),
      );
      if (meta.type === "scene" && meta.scene?.kind === "town") {
        if (
          expected &&
          JSON.stringify(meta.requires ?? {}) !==
            JSON.stringify(expected.requires ?? {})
        )
          throw Error("小镇素材依赖与清单不一致");
        for (const [id, min] of Object.entries(meta.requires ?? {})) {
          const dep = growth.workshop
            .available()
            .find((a) => a.id === id && a.layout === "npc");
          if (!dep || compareVersions(dep.version, min) < 0)
            throw Error("请先安装并启用 NPC 素材 " + id + " v" + min);
        }
      }
      if (meta.type === "story") {
        for (const [id, min] of Object.entries(meta.requires)) {
          if (meta.story.beats.some((b) => b.asset === id)) {
            const asset = growth.workshop
              .available()
              .find(
                (a) =>
                  a.id === id &&
                  a.entry === "asset" &&
                  a.layout === "fireworks",
              );
            if (!asset || compareVersions(asset.version, min) < 0)
              throw Error("请安装并启用故事素材 " + id + " v" + min);
            continue;
          }
          const dep = JSON.parse(find(id)?.meta ?? "null");
          if (
            !dep ||
            compareVersions(dep.version, min) < 0 ||
            (id === meta.worldId
              ? dep.type !== "world"
              : dep.type !== "scene" ||
                dep.worldId !== meta.worldId ||
                !dep.worlds.includes("3d"))
          )
            throw Error("缺少故事所需的世界或场景 " + id + " v" + min);
        }
      }
      if (meta.type === "world") {
        for (const [dep, ver] of Object.entries(meta.requires)) {
          const row = find(dep);
          if (!row) throw Error("请先安装场景 " + dep);
          const p = JSON.parse(row.meta);
          if (
            p.type !== "scene" ||
            p.worldId !== meta.id ||
            compareVersions(p.version, ver) < 0 ||
            !meta.worlds.includes(p.worlds[0])
          )
            throw Error("场景所属世界或版本不匹配：" + dep);
          await mountScene(p, join(root, row.filename));
          if (
            dep === meta.world.home &&
            (p.worlds[0] !== "3d" || !p.scene?.indoor)
          )
            throw Error("缺少三维住宅");
          if (dep === meta.world.town && p.scene?.kind !== "town")
            throw Error("小镇布局无效");
          if (
            Object.values(meta.world.rooms).includes(dep) &&
            p.worlds[0] !== "2d"
          )
            throw Error("平面房间维度不匹配");
        }
      }
      if (growth.workshop.hasVersion(meta.id) || growth.market.has(meta.id))
        throw Error("此 ID 已用于功能。");
      const previous = find(meta.id);
      if (previous) {
        const old = JSON.parse(previous.meta);
        if (
          wearableTypes.includes(meta.type) &&
          old.characterId !== meta.characterId
        )
          throw Error("不能更换所属角色");
        if (
          old.type === "scene" &&
          (meta.worldId !== old.worldId || meta.worlds[0] !== old.worlds[0])
        )
          throw Error("更新场景不能更换所属世界或维度");
        if (old.type === "skin" && old.characterId !== meta.characterId)
          throw Error("皮肤不能更换所属角色");
        if (old.type !== meta.type) throw Error("同一 ID 不能更换类型。");
        const cmp = compareVersions(meta.version, old.version);
        if (cmp < 0) throw Error("已安装更高版本。");
        if (!cmp) {
          await mountScene(old, join(root, previous.filename));
          return { type: meta.type, message: "已安装该版本。" };
        }
      }
      await mountScene(meta, temp, true);
      renameSync(temp, join(root, filename));
      try {
        db.prepare("INSERT OR REPLACE INTO market_assets VALUES(?,?,?)").run(
          meta.id,
          JSON.stringify(meta),
          filename,
        );
      } catch (e) {
        unlinkSync(join(root, filename));
        throw e;
      }
      if (previous) unlinkSync(join(root, previous.filename));
      return {
        type: meta.type,
        message: "已安装「" + meta.name + "」，可在本地已安装中使用。",
      };
    } finally {
      await rm(temp, { force: true });
    }
  }
  async function use({ id, owner, remove, attach, replaceModel }) {
    const item = current(id);
    if (remove) {
      if (
        item.type === "story" &&
        db
          .prepare(
            "select 1 from shared_world where json_extract(body,'$.narrative.id')=? and json_extract(body,'$.narrative.finished') is not 1",
          )
          .get(id)
      )
        throw Error("存档正在演绎这个故事，请先结束演绎。");
      if (
        ["world", "scene"].includes(item.type) &&
        db
          .prepare(
            "select 1 from market_assets a, json_each(a.meta,'$.requires') r where json_extract(a.meta,'$.type')='story' and r.key=?",
          )
          .get(id)
      )
        throw Error("已安装的故事依赖该资源，请先卸载故事。");
      if (item.type === "world" && worlds.used(id))
        throw Error("该世界有存档，已保留世界包。");
      if (item.type === "scene") {
        const deps = find(item.worldId);
        if (deps && Object.hasOwn(JSON.parse(deps.meta).requires, id))
          throw Error("这是已安装世界的必要场景。");
        if (
          worlds.used(item.worldId) &&
          db.prepare("select 1 from shared_world where instr(body,?)>0").get(id)
        )
          throw Error("该场景正在被存档使用。");
        db.prepare("delete from world_scene_links where id=?").run(id);
      }
      db.prepare("DELETE FROM market_assets WHERE id=?").run(id);
      unlinkSync(item.path);
      return { message: "已卸载资源包，已创建的角色和场景仍然保留。" };
    }
    if (item.type === "story") throw Error("请到世界设置选择故事。");
    if (item.type === "scene" || item.type === "world")
      throw Error("场景随世界加载，请在世界设置选择存档。");
    if (wearableTypes.includes(item.type)) {
      const collection = item.type === "collection";
      const list = collection
        ? Object.entries(item.requires).map(([name, min]) => {
            if (!find(name)) throw Error("请先安装依赖 " + name);
            const pack = current(name);
            if (
              pack.characterId !== item.characterId ||
              !["character", "skin", "outfit", "accessory"].includes(
                pack.type,
              ) ||
              compareVersions(pack.version, min) < 0
            )
              throw Error("依赖不兼容 " + name);
            return pack;
          })
        : [item];
      const parts = list
        .filter((p) => p.type !== "character")
        .map((p) => readResource(p.path, (v) => metadata(v, p)));
      const role = list.find((p) => p.type === "character");
      const apply = (target) => applyResources(db, target, parts);
      if (owner) {
        if (!store.confirmed(owner)) throw Error("请选择已有角色。");
        apply(owner);
        return { id: owner, message: "已加入衣橱，当前穿搭保持不变。" };
      }
      if (!role) throw Error("请选择对应角色。");
      const copy = await readPackage(
        db,
        createReadStream(role.path),
        voice.binding(),
        root,
        (key) => {
          const p = JSON.parse(store.read(key));
          p.created = Date.now();
          store.save(p);
          apply(key);
        },
        { check: (v) => metadata(v, role) },
      );
      return { ...copy, message: "已导入角色、皮肤和穿搭。" };
    }
    if (item.type === "skin") {
      if (!attach || !store.confirmed(attach))
        throw Error("请在对应角色的对话页选择皮肤。");
      return readPackage(db, createReadStream(item.path), null, root, null, {
        attach,
        check: (v) => metadata(v, item),
      });
    }
    const copy = await readPackage(
      db,
      createReadStream(item.path),
      voice.binding(),
      root,
      attach
        ? null
        : (key) => {
            const p = JSON.parse(store.read(key));
            p.created = Date.now();
            store.save(p);
          },
      {
        owner,
        attach,
        replaceModel: replaceModel === true,
        check: (v) => metadata(v, item),
      },
    );
    return {
      ...copy,
      message: "已加入通讯录「" + copy.name + "」。",
    };
  }
  async function nativeBranch(source) {
    const currentSave = worlds.current();
    const { world, name } = worlds.pack();
    if (world.entry !== "native" || !store.confirmed(source))
      throw Error("世界或联系人已变化。");
    const family = spaces(db).get(source)?.family;
    if (!family || !find(family))
      throw Error("请先安装对应的初始角色包以创建独立身份。");
    const template = current(family);
    if (template.type !== "character") throw Error("角色包类型不匹配");
    const branch = await readPackage(
      db,
      createReadStream(template.path),
      voice.binding(),
      root,
      (key) => {
        if (worlds.current().id !== currentSave.id) throw Error("世界已切换");
        const p = JSON.parse(store.read(key));
        const original = JSON.parse(store.read(source));
        p.created = Date.now();
        p.personality = original.personality;
        p.life = { ...p.life, ...world.origin };
        p.background = world.setting;
        p.dynamicAnswers = [];
        p.extraAnswers = {};
        p.identity.name = (original.identity.name + " · " + name).slice(0, 24);
        store.save(p);
        db.prepare("INSERT INTO native_profiles VALUES(?,?,?)").run(
          currentSave.id,
          source,
          key,
        );
      },
      { check: (v) => metadata(v, template) },
    );
    return branch.id;
  }
  async function share(params, res) {
    const {
      owner: person,
      location,
      type,
      id,
      version,
      installed,
    } = Object.fromEntries(params);
    const owner = type === "scene" ? worlds.id() : person;
    if (type === "scene" && !installed && person !== owner)
      throw Error("世界已切换");
    function headers(item) {
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, no-store",
        "Content-Disposition":
          'attachment; filename="' +
          item.id +
          "-" +
          item.version +
          "." +
          item.type +
          '.soulstage"',
      });
    }
    if (installed) {
      const item = current(installed);
      headers(item);
      return pipeline(createReadStream(item.path), res);
    }
    if (type === "outfit") {
      const { bytes, meta } = exportLook(
        db,
        owner,
        params.get("source"),
        id,
        version,
      );
      headers(meta);
      return res.end(bytes);
    }
    const row =
      type === "scene"
        ? db
            .prepare("SELECT name FROM locations WHERE owner=? AND id=?")
            .get(owner, location)
        : db
            .prepare(
              "SELECT json_extract(document,'$.identity.name') name FROM profiles WHERE id=?",
            )
            .get(owner);
    const addon = metadata({
      type,
      id,
      version,
      name: row?.name,
      worldId: worlds.id(),
      ...(type === "character"
        ? {
            characterId: id,
            family: id,
            defaultSkins: {
              "2d": id.replace(".character.", ".skin.") + ".original",
            },
          }
        : {}),
    });
    if (
      type === "character" &&
      !db.prepare("SELECT 1 FROM avatar_models WHERE profile=?").get(owner)
    )
      throw Error("请先完成角色形象。");
    headers(addon);
    await writePackage(file, owner, res, { addon, location });
  }
  async function installMaterial(source, dep, updated, min, layout) {
    const prior = growth.workshop.info().installed.find((m) => m.id === dep.id);
    if (prior && compareVersions(prior.version, min) >= 0) return "current";
    const module = await source.download(dep.id, dep.version, updated);
    if (module.entry !== "asset" || module.layout !== layout)
      throw Error("场景或故事所需素材类型不匹配");
    growth.configureAddon({ module });
    return prior ? "updated" : "installed";
  }
  return { info, install, installMaterial, use, share, find, nativeBranch };
}
