import {
  activeWorldId,
  decorOwner,
} from "../../adapters/persistence/scene-ownership.mjs";
import { refreshLayout } from "./spatial.mjs";
import { grounded } from "./ground.mjs";
import { defaultPlacement } from "../growth/engineer.mjs";
import { readFileSync, existsSync } from "node:fs";
import { frame, inspectProp } from "./composition.mjs";
import { paint, sceneProp } from "./prop-geometry.mjs";

export async function repairProp(world, models, db, owner, cmd, growth) {
  const scene = world.view(owner),
    { location, place } = scene;
  if (
    location !== cmd.location ||
    place.revision !== cmd.revision ||
    place.original
  )
    throw Error("场景已变化");
  const target = place.objects.find((o) => o.uid === cmd.uid);
  if (!target || target.asset || target.furnitureId)
    throw Error("请选择可检修的独立图层");
  const row = db
    .prepare("SELECT layout,image FROM locations WHERE owner=? AND id=?")
    .get(activeWorldId(db), location);
  if (!row) throw Error("缺少场景底图");
  const layout = JSON.parse(row.layout);
  const original = layout.objects.find((o) => o.index === target.index);
  if (!original) throw Error("未找到原始物件");
  const vision = cmd.geometryOnly === true ? null : models.vision.client();
  if (!vision && cmd.geometryOnly !== true) throw Error("未配置视觉模型");
  const base = await frame(row.image);
  const others = place.objects.filter((o) => o.uid !== cmd.uid);
  for (const o of others) {
    const bytes = o.furnitureId
      ? world.kit.furnitureImage(owner, o.furnitureId)
      : ["homeprops", "parkprops"].includes(o.asset)
        ? readFileSync(
            (existsSync("dist/stage")
              ? "dist/stage/"
              : "workbench/frontend/public/stage/") +
              "kits/" +
              o.asset +
              ".png",
          )
        : world.object(location, o.index);
    paint(base, await frame(bytes), o);
  }
  const layer = world.object(location, original.index);
  if (cmd.op === "engineer") {
    const report = await growth.diagnose(owner, {
      place,
      object: original,
      background: await frame(base, true),
      layer,
      source: defaultPlacement,
      current: target,
      vision,
      signal: AbortSignal.timeout(420000),
    });
    return report.unchanged
      ? "已检查当前画面，未发现需要修改的缺陷。"
      : "天理已通过回放验证并启用定位补丁 #" + report.version + "。";
  }
  const pixels = await frame(layer);
  const result = await inspectProp(
    vision,
    base,
    pixels,
    { ...place, objects: others },
    original,
  );
  const current = world.view(owner);
  if (
    current.location !== location ||
    current.place.revision !== place.revision
  )
    throw Error("布置已变化");
  const update = sceneProp(result.object, place.indoor);
  Object.assign(original, result.object);
  db.exec("SAVEPOINT check_scene_prop");
  try {
    const changed = db
      .prepare(
        "UPDATE locations SET layout=? WHERE id=? AND owner=? AND layout=?",
      )
      .run(JSON.stringify(layout), location, activeWorldId(db), row.layout);
    if (!changed.changes) throw Error("底图已变化");
    const saved = db
      .prepare("SELECT layout FROM stage_layout WHERE owner=? AND location=?")
      .get(decorOwner(db, owner, location), location);
    if (saved) {
      const state = JSON.parse(saved.layout);
      for (const o of state.objects ?? [])
        if (o.uid === cmd.uid) {
          delete o.metric;
          Object.assign(o, update, { uid: o.uid, on: o.on });
        }
      if (state.spatial)
        Object.assign(
          state,
          refreshLayout(place, grounded(state.objects, place.ground)),
        );
      state.revision = place.revision + 1;
      db.prepare(
        "UPDATE stage_layout SET layout=? WHERE owner=? AND location=?",
      ).run(JSON.stringify(state), decorOwner(db, owner, location), location);
    }
    db.exec("RELEASE check_scene_prop");
  } catch (e) {
    db.exec("ROLLBACK TO check_scene_prop;RELEASE check_scene_prop");
    throw e;
  }
  return result.object.review;
}
