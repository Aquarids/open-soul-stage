import { poseCount } from "../../modules/world/turn-sequence.mjs";

function requirePart(value, label) {
  if (!value)
    throw Error("角色素材缺失或不完整：" + label + "。请补齐后再导入。");
}

function parse(data, label) {
  try {
    return JSON.parse(
      typeof data === "string" ? data : Buffer.from(data).toString(),
    );
  } catch {
    requirePart(false, label);
  }
}

function validFrame(frame) {
  return (
    Array.isArray(frame) &&
    frame.length >= 6 &&
    frame.slice(0, 6).every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
    frame[0] < frame[2] &&
    frame[1] < frame[3]
  );
}

export function checkSpatialAvatar(model) {
  const groups = new Set(model.parts.map((p) => p[10]));
  for (const part of model.wardrobe?.pieces ?? [])
    for (const p of part.parts) groups.add(p[10]);
  for (const name of [
    "root",
    "eyes",
    "closed",
    "mouth",
    "armL",
    "armR",
    "legL",
    "legR",
  ])
    requirePart(groups.has(name), "3D 形象部件 " + name);
  for (const name of ["armL", "armR", "legL", "legR"])
    requirePart(Number.isFinite(model.pivots?.[name]), "3D 动作关节 " + name);
}

export function checkMotionKit(plates, cache, original = false) {
  const rig = parse(
    typeof cache["dance.json"] === "string"
      ? Buffer.from(cache["dance.json"], "base64")
      : cache["dance.json"],
    "动作骨架",
  );
  requirePart(
    rig?.actions?.some((a) => a.id === "walk" && a.frames?.length > 1),
    "行走动作",
  );
  requirePart(
    rig?.a &&
      rig.sprite?.head &&
      rig.sprite?.torso &&
      rig.sprite?.thighL &&
      rig.sprite?.thighR &&
      rig.sprite?.shoeL &&
      rig.sprite?.shoeR,
    "动作骨架",
  );
  requirePart(cache["dance.png"]?.length, "动作贴图");
  requirePart(rig.a.features, "五官定位");
  for (const part of [
    "head",
    "fringe",
    "eyeL",
    "eyeR",
    "irisL",
    "irisR",
    "lidL",
    "lidR",
    ...(rig.faceVersion ? ["browL", "browR", "nose"] : []),
    "mouth",
    "mouthOpen",
    "mouthSmile",
    "mouthHush",
  ]) {
    const rect = rig.sprite[part];
    requirePart(
      Array.isArray(rect) &&
        rect.length >= 6 &&
        rect.slice(0, 6).every(Number.isFinite) &&
        rect[0] >= 0 &&
        rect[1] >= 0 &&
        rect[2] > 0 &&
        rect[3] > 0 &&
        rect[0] + rect[2] <= 2048 &&
        rect[1] + rect[3] <= 2048,
      "五官图层 " + part,
    );
  }
  const count = rig.sprite.tail ? 4 : 3;
  const required = [
    ["layers/whole", "一体式身体"],
    ["layers/profile", "侧向行走", count],
    ["layers/rear", "背向行走", count],
    ["layers/1", "正面到侧面转身", poseCount],
    ["layers/2", "侧面到背面转身", poseCount],
  ];
  if (original) required.unshift(["0", "三视图", 9]);
  for (const [slot, label, length] of required) {
    const row = plates.find((p) => p.slot === slot);
    requirePart(row?.bytes?.length, label);
    if (!length) continue;
    const frames = parse(row.info, label)?.frames;
    requirePart(
      Array.isArray(frames) && frames.length === length,
      label +
        "（需要 " +
        length +
        " 格，实际 " +
        (Array.isArray(frames) ? frames.length : 0) +
        " 格）",
    );
    requirePart(
      frames.every(validFrame) &&
        new Set(frames.map((f) => f.slice(0, 4).join())).size === length,
      label + "（帧坐标无效或重复）",
    );
  }
}

export function checkCharacterKit(db, owner, spatial) {
  const one = (sql, ...params) => db.prepare(sql).get(owner, ...params);
  requirePart(
    one(
      "SELECT 1 FROM character_voices WHERE profile_id=? AND confirmed=1 AND length(audio)>0",
    ),
    "已确认音色",
  );
  if (spatial) return;
  const all = (sql, ...params) => db.prepare(sql).all(owner, ...params);
  const model = one(
    "SELECT version,entry,length(zip) AS size FROM avatar_models WHERE profile=?",
  );
  requirePart(model?.version && model.entry && model.size, "Live2D 模型");
  const base = model.version;
  requirePart(
    one(
      "SELECT 1 FROM sleep_art WHERE owner=? AND version=? AND length(image)>0",
      base,
    ),
    "卧室睡眠图",
  );
  const ref = one(
    "SELECT r.id FROM avatar_workspace w JOIN avatar_refs r ON r.profile=w.profile AND r.id=w.model_ref WHERE w.profile=? AND length(r.image)>0",
  );
  requirePart(ref, "模型绑定的立绘");
  const paths = new Set(
    all("SELECT path FROM avatar_files WHERE profile=? AND length(data)>0").map(
      (r) => r.path,
    ),
  );
  const file = one(
    "SELECT data FROM avatar_files WHERE profile=? AND path=?",
    model.entry,
  );
  const assets = parse(file?.data, "模型入口")?.FileReferences;
  requirePart(
    assets?.Moc &&
      assets.Textures?.length &&
      assets.Expressions?.length &&
      ["Idle", "Blink", "Talk"].every((k) => assets.Motions?.[k]?.length),
    "待机、眨眼、说话与表情",
  );
  for (const path of [
    assets.Moc,
    ...assets.Textures,
    ...assets.Expressions.map((v) => v.File),
    ...Object.values(assets.Motions)
      .flat()
      .map((v) => v.File),
    ...["Physics", "DisplayInfo", "Pose"]
      .filter((k) => assets[k])
      .map((k) => assets[k]),
    "dance.json",
    "dance.png",
  ])
    requirePart(paths.has(path), path || "模型引用文件");
  const manifest = parse(
    one(
      "SELECT manifest FROM dressing_sets WHERE owner=? AND base=? AND binding=?",
      base,
      base,
    )?.manifest,
    "原装穿搭绑定",
  );
  requirePart(
    manifest?.origin === base &&
      manifest.skeleton === base &&
      manifest.bodyMode === "whole" &&
      manifest.bank,
    "原装穿搭绑定",
  );
  const pages = new Set(
    all(
      "SELECT hash FROM dressing_pages WHERE owner=? AND base=? AND length(bytes)>0",
      base,
    ).map((r) => r.hash),
  );
  for (const name of new Set([
    "trunk",
    "arm",
    "leg",
    "sideHair",
    "rearHair",
    "top",
    "sleeves",
    "legs",
    "shoes",
    ...Object.keys(manifest.bank),
  ]))
    requirePart(pages.has(manifest.bank[name]?.page), "原装部件 " + name);
  const plates = all(
    "SELECT slot, info, substr(bytes,1,24) AS bytes FROM stage_plates WHERE owner=? AND binding=?",
    base,
  );
  const cache = Object.fromEntries(
    all(
      "SELECT path, CASE WHEN path='dance.json' THEN bytes ELSE substr(bytes,1,24) END AS data FROM dressing_cache WHERE owner=? AND base=? AND binding=?",
      base,
      base,
    ).map((r) => [r.path, r.data]),
  );
  checkMotionKit(plates, cache, true);
}
