import {
  motionFiles as paths,
  motionPlates as slots,
  runtimeBinding,
  plateInfo,
  runtimeRig,
} from "./starter.mjs";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { spaces, validateMesh } from "../../modules/world/dimensions.mjs";
import { checkMotionKit, checkSpatialAvatar } from "./character-kit.mjs";
import {
  compareVersions,
  validId,
  validVersion,
} from "../../modules/workshop/registry.mjs";
export const wearableTypes = ["outfit", "accessory", "collection"];
export function readResource(path, check) {
  const raw = gunzipSync(readFileSync(path), {
    maxOutputLength: 192 * 1024 * 1024,
  });
  let offset = 0;
  function next() {
    const length = raw.readUInt32BE(offset);
    offset += 4;
    const value = JSON.parse(raw.toString("utf8", offset, offset + length));
    offset += length;
    return value;
  }
  const header = next(),
    meta = header.addon;
  check(meta);
  const collection = meta.type === "collection",
    skin = meta.type === "skin";
  const format = collection ? "collection" : skin ? "skin" : "wearable";
  if (
    header.format !== "SoulStage/" + format + "/1" ||
    !validId(meta.characterId)
  )
    throw Error("资源包所属角色或格式不正确。");
  const body = collection || skin ? null : next();
  if (next().end !== (body ? 1 : 0) || offset !== raw.length)
    throw Error("资源包记录不完整。");
  if (skin) checkSpatialAvatar(validateMesh(header.geometry));
  else if (collection) {
    const deps = Object.entries(meta.requires ?? {});
    if (
      !deps.length ||
      deps.length > 128 ||
      !meta.requires[meta.characterId] ||
      deps.some(([k, v]) => k === meta.id || !validId(k) || !validVersion(v))
    )
      throw Error("整合包依赖无效。");
  } else {
    const { flat, solid } = body;
    if (
      (!flat && !solid) ||
      meta.worlds?.includes("2d") !== !!flat ||
      meta.worlds?.includes("3d") !== !!solid
    )
      throw Error("声明的皮肤适配与实际素材不匹配。");
    if (flat) {
      if (
        !Array.isArray(flat.items) ||
        !flat.pages ||
        !Object.values(meta.variants ?? {}).some((v) => v.renderer === "live2d")
      )
        throw Error("缺少 Live2D 单品信息。");
      if (
        !flat.items.length ||
        flat.items.some(
          (item) => !flat.pages[JSON.parse(item.material).page]?.length,
        )
      )
        throw Error("缺少单品贴图。");
      if (meta.type === "outfit") {
        if (!flat.manifest?.bank) throw Error("缺少服装绑定。");
        checkMotionKit(flat.plates ?? [], flat.cache ?? {});
      }
    }
    if (solid) {
      if (
        !Array.isArray(solid.pieces) ||
        !solid.pieces.length ||
        !Array.isArray(solid.outfits) ||
        (meta.type === "outfit" && !solid.outfits.length) ||
        !Object.values(meta.variants ?? {}).some(
          (v) => v.renderer === "three" && validId(v.rigId),
        )
      )
        throw Error("缺少三维单品或骨架。");
      for (const item of solid.pieces) validateMesh(item);
    }
  }
  return { meta, body, model: header.geometry };
}
function bindFlat(db, owner, meta, flat, link) {
  const base = db
    .prepare("SELECT version FROM avatar_models WHERE profile=?")
    .get(owner)?.version;
  if (!base) return null;
  const original = db
    .prepare(
      "SELECT manifest FROM dressing_sets WHERE owner=? AND base=? AND binding=?",
    )
    .get(owner, base, base);
  if (!original) throw Error("需要先准备原装模型。");
  const { origin, skeleton } = JSON.parse(original.manifest);
  const page = db.prepare(
    "INSERT OR IGNORE INTO dressing_pages VALUES(?,?,?,?)",
  );
  const piece = db.prepare(
    "INSERT OR IGNORE INTO wardrobe_items VALUES(?,?,?,?,?,?,?)",
  );
  for (const [hash, bytes] of Object.entries(flat.pages))
    page.run(owner, base, hash, Buffer.from(bytes, "base64"));
  for (const r of flat.items) {
    const material = JSON.parse(r.material);
    if (
      !db
        .prepare(
          "SELECT 1 FROM dressing_pages WHERE owner=? AND base=? AND hash=?",
        )
        .get(owner, base, material.page)
    )
      throw Error("缺少单品贴图。");
    piece.run(owner, base, r.slot, r.id, r.name, r.material, r.fit);
  }
  if (meta.type === "accessory") return null;
  const current = db
    .prepare(
      "SELECT id,status FROM creations WHERE owner=? AND base=? AND kind='outfit' AND name=?",
    )
    .get(owner, base, meta.name);
  if (current && current.id !== link?.binding) {
    if (current.status !== "ready")
      throw Error("已有同名服装，请先处理原制作任务。");
    return null;
  }
  if (
    link?.binding &&
    !db
      .prepare(
        "SELECT 1 FROM creations WHERE owner=? AND base=? AND id=? AND kind='outfit'",
      )
      .get(owner, base, link.binding)
  )
    throw Error("当前衣橱的服装绑定已变更。");
  const id = link?.binding ?? randomUUID();
  const manifest = { ...flat.manifest, origin, skeleton };
  for (const row of Object.values(manifest.bank))
    if (
      !db
        .prepare(
          "SELECT 1 FROM dressing_pages WHERE owner=? AND base=? AND hash=?",
        )
        .get(owner, base, row.page)
    )
      throw Error("原装与当前服装骨架不匹配。");
  const bytes = (v) => Buffer.from(v, "base64");
  db.prepare(
    `INSERT INTO creations(id,owner,kind,name,description,status,phase,entry,base,created,reference)
 VALUES(?,?,'outfit',?,?,'ready','已收录','character.model3.json',?,?,?)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,reference=excluded.reference,status='ready'`,
  ).run(id, owner, meta.name, meta.name, base, Date.now(), null);
  db.prepare("INSERT OR REPLACE INTO dressing_sets VALUES(?,?,?,?)").run(
    owner,
    base,
    id,
    JSON.stringify(manifest),
  );
  for (const k of paths)
    db.prepare("INSERT OR REPLACE INTO dressing_cache VALUES(?,?,?,?,?)").run(
      owner,
      base,
      id,
      k,
      bytes(flat.cache[k]),
    );
  for (const slot of slots) {
    const row = flat.plates.find((p) => p.slot === slot);
    db.prepare("INSERT OR REPLACE INTO stage_plates VALUES(?,?,?,?,?,?)").run(
      owner,
      id,
      slot,
      randomUUID(),
      row.info,
      bytes(row.bytes),
    );
  }
  return id;
}
export function applyResources(db, owner, resources) {
  const dim = spaces(db),
    state = dim.info(owner);
  db.exec("SAVEPOINT apply_resources");
  try {
    for (const { meta, body, model } of resources) {
      if (meta.characterId !== state.characterId)
        throw Error("请先选择对应角色。");
      if (meta.type === "skin") {
        if (state.skinId !== meta.id || state.skinVersion !== meta.version) {
          const selected =
            state.skinId === meta.id && state.three
              ? dim.closet.catalog(owner).wearing
              : undefined;
          dim.bindSkin(owner, meta, model);
          dim.save(owner, {
            form: state.form,
            ...(selected ? { wearing: selected } : {}),
          });
        }
        continue;
      }
      const link = db
        .prepare("SELECT * FROM wearable_links WHERE owner=? AND package=?")
        .get(owner, meta.id);
      if (link && compareVersions(link.version, meta.version) >= 0) continue;
      const flatId =
        state.defaultSkins?.["2d"] ?? state.characterId + ".original";
      if (
        !body.solid &&
        (!state.two || meta.variants[flatId]?.renderer !== "live2d")
      )
        throw Error("该服装不支持当前皮肤。");
      const binding =
        body.flat && meta.variants[flatId]?.renderer === "live2d"
          ? bindFlat(db, owner, meta, body.flat, link)
          : null;
      const solid = body.solid
        ? JSON.stringify({
            pieces: body.solid.pieces,
            outfits: body.solid.outfits,
            variants: meta.variants,
          })
        : null;
      db.prepare("INSERT OR REPLACE INTO wearable_links VALUES(?,?,?,?,?)").run(
        owner,
        meta.id,
        meta.version,
        binding,
        solid,
      );
    }
    if (dim.get(owner)?.has3) dim.closet.catalog(owner);
    db.exec("RELEASE apply_resources");
  } catch (e) {
    db.exec("ROLLBACK TO apply_resources; RELEASE apply_resources");
    throw e;
  }
}

export function exportLook(db, owner, source, id, version) {
  const dim = spaces(db),
    state = dim.info(owner);
  if (!validId(id) || !validVersion(version) || !state.family || !source)
    throw Error("请选择已关联角色及其服装。");
  const meta = {
    type: "outfit",
    id,
    version,
    characterId: state.family,
    description: "独立穿搭",
    worlds: [],
    variants: {},
  };
  const body = {};
  if (source.startsWith("3d:")) {
    const look = dim.closet.share(owner, source.slice(3));
    if (!state.skinId || !look) throw Error("无法导出三维穿搭。");
    meta.worlds = ["3d"];
    meta.name = look.outfits[0].name;
    meta.variants[state.skinId] = { renderer: "three", rigId: state.rigId };
    body.solid = look;
  } else {
    const row = db
      .prepare(
        "SELECT c.name,d.manifest,d.base FROM creations c JOIN dressing_sets d ON c.owner=d.owner AND c.base=d.base AND d.binding=c.id JOIN avatar_models m ON c.owner=m.profile AND c.base=m.version WHERE c.owner=? AND c.id=? AND c.status='ready' AND c.kind='outfit'",
      )
      .get(owner, source);
    if (!row) throw Error("没有这套服装");
    const manifest = runtimeBinding(JSON.parse(row.manifest));
    const pages = {},
      items = [],
      cache = {};
    const used = new Set(Object.values(manifest.bank).map((p) => p.page));
    const b64 = (v) => Buffer.from(v).toString("base64");
    for (const hash of used)
      pages[hash] = b64(
        db
          .prepare(
            "SELECT bytes FROM dressing_pages WHERE owner=? AND base=? AND hash=?",
          )
          .get(owner, row.base, hash).bytes,
      );
    for (const i of db
      .prepare(
        "SELECT slot,id,name,material,fit FROM wardrobe_items WHERE owner=? AND base=?",
      )
      .all(owner, row.base)) {
      const p = JSON.parse(i.material);
      if (
        manifest.bank[i.slot]?.page === p.page &&
        JSON.stringify(manifest.bank[i.slot]) === JSON.stringify(p)
      )
        items.push(i);
    }
    for (const path of paths)
      cache[path] = b64(
        db
          .prepare(
            "SELECT bytes FROM dressing_cache WHERE owner=? AND base=? AND binding=? AND path=?",
          )
          .get(owner, row.base, source, path).bytes,
      );
    cache["dance.json"] = runtimeRig(
      Buffer.from(cache["dance.json"], "base64"),
    ).toString("base64");
    const plates = slots.map((slot) => {
      const p = db
        .prepare(
          "SELECT bytes,info FROM stage_plates WHERE owner=? AND binding=? AND slot=?",
        )
        .get(owner, source, slot);
      return { slot, bytes: b64(p.bytes), info: plateInfo(p.info) };
    });
    body.flat = {
      manifest,
      pages,
      items,
      plates,
      cache,
    };
    meta.name = row.name;
    meta.worlds = ["2d"];
    meta.variants[state.defaultSkins?.["2d"] ?? state.family + ".original"] = {
      renderer: "live2d",
    };
  }
  const frames = [
    { format: "SoulStage/wearable/1", addon: meta },
    body,
    { end: 1 },
  ].flatMap((v) => {
    const b = Buffer.from(JSON.stringify(v)),
      size = Buffer.alloc(4);
    size.writeUInt32BE(b.length);
    return [size, b];
  });
  return { meta, bytes: gzipSync(Buffer.concat(frames), { level: 1 }) };
}
