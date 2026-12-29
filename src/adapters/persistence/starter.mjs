export const starterAssets = new Set([
  "profiles",
  "character_voices",
  "creations",
  "dressing_sets",
  "dressing_pages",
  "dressing_cache",
  "wardrobe_items",
  "stage_plates",
  "sleep_art",
]);
export const motionFiles = ["dance.json", "dance.png"];
export const motionPlates = [
  "layers/whole",
  "layers/profile",
  "layers/rear",
  "layers/1",
  "layers/2",
];

export function runtimeRig(bytes) {
  const rig = JSON.parse(Buffer.from(bytes));
  delete rig.skeletonCheck;
  delete rig.faceRegistration;
  if (rig.secondary) delete rig.secondary.check;
  if (rig.handCheck)
    rig.handCheck = { base: { wrist: rig.handCheck.base?.wrist } };
  if (rig.wristJoins)
    for (const [side, join] of Object.entries(rig.wristJoins))
      rig.wristJoins[side] = { overlap: join.overlap };
  if (rig.wardrobe) {
    for (const key of ["alignment", "widthFit", "joints"])
      delete rig.wardrobe[key];
  }
  return Buffer.from(JSON.stringify(rig));
}
export function runtimeBinding(manifest) {
  const { version, bodyMode, bank, fit, labels, changed } = manifest;
  return { version, bodyMode, bank, fit, labels, changed };
}
export function plateInfo(info) {
  const { frames, continuous, widthChecked, connected, separateHair } =
    JSON.parse(info);
  return JSON.stringify({
    frames,
    continuous,
    widthChecked,
    connected,
    separateHair,
  });
}
export function runtimeModel(db, owner) {
  const model = db
    .prepare("SELECT version,entry,route FROM avatar_models WHERE profile=?")
    .get(owner);
  const portrait = db
    .prepare(
      "SELECT r.image FROM avatar_workspace w JOIN avatar_refs r ON r.profile=w.profile AND r.id=w.model_ref WHERE w.profile=?",
    )
    .get(owner)?.image;
  const appearance = db
    .prepare(
      "SELECT appearance FROM avatar_attire WHERE profile=? AND version=?",
    )
    .get(owner, model.version)?.appearance;
  const files = {};
  for (const { path, data } of db
    .prepare("SELECT path,data FROM avatar_files WHERE profile=?")
    .iterate(owner)) {
    if (
      ["face.png", "mouths.png", "poses.png", "landmarks.png"].includes(path) ||
      path.startsWith("inspection/")
    )
      continue;
    files[path] = (
      path === "dance.json" ? runtimeRig(data) : Buffer.from(data)
    ).toString("base64");
  }
  return { ...model, portrait, appearance, files };
}
export function starterFilter(db, owner, base) {
  const set = db
    .prepare(
      "SELECT manifest FROM dressing_sets WHERE owner=? AND base=? AND binding=?",
    )
    .get(owner, base, base);
  if (!set) throw Error("缺少原装穿搭绑定");
  const manifest = runtimeBinding(JSON.parse(set.manifest));
  const pages = new Set(Object.values(manifest.bank).map((v) => v.page));
  function select(table, row) {
    switch (table) {
      case "profiles": {
        const p = JSON.parse(row.document);
        p.created = row.created = 1;
        row.document = JSON.stringify(p);
        break;
      }
      case "character_voices": {
        const { transcript, reference } = JSON.parse(row.design);
        row.design = JSON.stringify({ transcript, reference });
        break;
      }
      case "creations":
        if (
          row.base !== base ||
          row.status !== "ready" ||
          !["action", "expression"].includes(row.kind) ||
          !row.clip
        )
          return false;
        break;
      case "sleep_art":
        return row.version === base;
      case "dressing_sets":
        if (row.base !== base || row.binding !== base) return false;
        row.manifest = JSON.stringify({
          ...manifest,
          origin: base,
          skeleton: base,
        });
        break;
      case "dressing_pages":
        return row.base === base && pages.has(row.hash);
      case "wardrobe_items":
        return row.base === base && pages.has(JSON.parse(row.material).page);
      case "dressing_cache":
        if (
          row.base !== base ||
          row.binding !== base ||
          !motionFiles.includes(row.path)
        )
          return false;
        if (row.path === "dance.json") row.bytes = runtimeRig(row.bytes);
        break;
      case "stage_plates":
        if (
          row.binding !== base ||
          !(row.slot === "0" || motionPlates.includes(row.slot))
        )
          return false;
        row.info = plateInfo(row.info);
        break;
    }
    return true;
  }
  return { select };
}
