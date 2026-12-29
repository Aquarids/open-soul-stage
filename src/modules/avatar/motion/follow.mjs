import { headFrame } from "./neck.mjs";
import { continuousRig } from "./connected.mjs";
import { installProfile } from "./profile.mjs";
import { drape } from "./cloth.mjs";
import { bindEyeMasks, irisCoverage } from "./eyeMasks.mjs";
import { idleArms } from "./idle-arms.mjs";
import {
  actionTransforms,
  swaps,
  fittedLayers,
  installAttachments,
  mouthMesh,
  lashMesh,
} from "./live.mjs";
import { restTransform } from "./rest.mjs";
const unit = (n) => Math.max(-1, Math.min(1, n || 0));
export function followPose(read) {
  const yaw = unit(read("ParamAngleX") / 30),
    pitch = unit(read("ParamAngleY") / 30);
  const roll = unit(read("ParamAngleZ") / 30);
  const breath = unit(read("ParamBreath"));
  return {
    yaw,
    pitch,
    roll,
    breath,
    eyeOpen: Math.min(read("ParamEyeLOpen") ?? 1, read("ParamEyeROpen") ?? 1),
    parameters: {
      ParamAngleX: 0,
      ParamAngleY: 0,
      ParamAngleZ: 0,
      ParamBodyAngleX: 0,
      ParamBodyAngleY: 0,
      ParamBodyAngleZ: 0,
      ParamBodyLean: 0,
      ParamBreath: 0,
      ParamHairFront21: 0,
      ParamHairFront22: 0,
      ParamHairFront2Y: 0,
      ParamEyeLBounce: 0,
      ParamEyeRBounce: 0,
      ParamEyeBallX: unit(read("ParamEyeBallX")) * 0.68,
      ParamEyeBallY: unit(read("ParamEyeBallY")) * 0.45,
    },
  };
}
export function sharedFollow(
  core,
  anchors,
  width,
  height,
  pixelsPerUnit,
  rig,
  renderer,
) {
  const transforms = new Map();
  const original = core.getDrawableVertices;
  const cache = new Map();
  let skull,
    pose,
    dynamics,
    fitted,
    scowl = 0;
  let outfitLayers = {},
    connected,
    hidden = new Set();
  let overridden = new Set();
  const delta = [0, 0];
  const [nx, ny] = anchors.neck;
  const fadeStart = ny + 24,
    fadeEnd = Math.max(fadeStart + 80, anchors.waist[1] + 40);
  const scale = Math.max(48, Math.min(150, anchors.eyeR[0] - anchors.eyeL[0]));
  const ox = width / 2,
    oy = height / 2;
  const names = new Map();
  const neutralHead = new Map();
  const attachments = installAttachments(core, names);
  let action,
    generatedMouth,
    armPose,
    eyeShift,
    farArm = "";
  const armMotion = rig?.a?.wristL && rig?.a?.wristR ? idleArms(rig) : null;
  const lips = new Set();
  const irises = new Map(),
    pupils = new Map();
  if (rig && core.getDrawableId && core.getDrawableCount) {
    for (let i = 0; i < core.getDrawableCount(); i++) {
      const id = core.getDrawableId(i);
      if (rig.sprite?.head && /^ArtMesh(Face|HairFront\d*)$/.test(id)) {
        neutralHead.set(i, original.call(core, i).slice());
        names.set(i, id === "ArtMeshFace" ? "head" : "fringe");
        transforms.set(i, undefined);
      }
      if (
        /^ArtMesh(Irides|Layer)[LR]$/.test(id) &&
        rig.layers?.parts?.includes("pupilL")
      ) {
        const v = original.call(core, i);
        if (!v.length) continue;
        let x = 0,
          y = 0;
        for (let j = 0; j < v.length; j += 2) {
          x += v[j];
          y += v[j + 1];
        }
        x = ox + (x * 2 * pixelsPerUnit) / v.length;
        y = oy - (y * 2 * pixelsPerUnit) / v.length;
        const side = x < nx ? "L" : "R";
        const eye = anchors["eye" + side];
        if (Math.hypot(eye[0] - x, eye[1] - y) > scale * 0.38) continue;
        if (id.startsWith("ArtMeshIrides")) {
          irises.set(side, { index: i, base: v.slice() });
          names.set(i, "iris" + side);
        } else {
          pupils.set(i, side);
          names.set(i, "pupil" + side);
        }
        transforms.set(i, undefined);
      }
      if (
        /^ArtMeshEyelash[LR]$/.test(id) ||
        (rig.faceVersion && /^ArtMeshIrides[LR]$/.test(id))
      ) {
        names.set(
          i,
          (id.includes("Eyelash") ? "lid" : "iris") +
            (id.endsWith("L") ? "R" : "L"),
        );
        transforms.set(i, undefined);
      }
      if (/^ArtMeshEyewhite[LR]$/.test(id)) {
        names.set(i, id.endsWith("L") ? "eyeR" : "eyeL");
        transforms.set(i, undefined);
      }
      if (rig.lips && id === "ArtMeshMouth") {
        names.set(i, "mouth");
        transforms.set(i, undefined);
      } else if (/^ArtMeshMouth_lip_/.test(id)) {
        lips.add(i);
        transforms.set(i, undefined);
      }
    }
  }
  const unbindEyes = bindEyeMasks(core, renderer, pupils, irises);
  const originalOrders = core.getDrawableRenderOrders;
  const originalOpacity = core.getDrawableOpacity;
  const identify = (index, src) => {
    if (rig && !transforms.has(index))
      transforms.set(
        index,
        restTransform(src, rig, width, height, pixelsPerUnit, (name) =>
          names.set(index, name),
        ),
      );
  };
  if (rig && originalOrders) {
    const orderCache = new Map();
    core.getDrawableRenderOrders = function () {
      if (orderCache.has(farArm)) return orderCache.get(farArm);
      const current = originalOrders.call(this);
      const indices = Array.from(current.keys());
      for (const i of indices) identify(i, original.call(this, i));
      const layer = (i) =>
        rig.wardrobe?.cuff &&
        /^(upper|fore|hand|elbowCap)[LR]$/.test(names.get(i))
          ? (farArm && names.get(i).endsWith(farArm) ? -6 : 1) +
            { upper: 0, hand: 1, fore: 2, elbowCap: 3 }[
              names.get(i).slice(0, -1)
            ]
          : farArm && ["hairBack", "tail"].includes(names.get(i))
            ? -2
            : farArm &&
                /^(fore|hand|elbowCap|upper|shoulderCap)[LR]$/.test(
                  names.get(i),
                ) &&
                names.get(i).endsWith(farArm)
              ? -1
              : /^fore[LR]$/.test(names.get(i))
                ? 2
                : /^(hand|elbowCap)[LR]$/.test(names.get(i))
                  ? 1
                  : 0;
      indices.sort((a, b) => layer(a) - layer(b) || current[a] - current[b]);
      const sorted = current.slice();
      indices.forEach((id, rank) => (sorted[id] = rank));
      orderCache.set(farArm, sorted);
      return sorted;
    };
  }
  if (rig && originalOpacity)
    core.getDrawableOpacity = function (i) {
      if (generatedMouth && lips.has(i)) return 0;
      const opacity = originalOpacity.call(this, i);
      const part = names.get(i);
      if (hidden.has(part)) return 0;
      if (outfitLayers[part]?.opacity != null)
        return outfitLayers[part].opacity;
      if (!pose || !/^(eye|iris|pupil|lid)[LR]$/.test(part)) return opacity;
      const key = part.endsWith("R") ? "ParamEyeLOpen" : "ParamEyeROpen";
      const openness = pose.parameters[key] ?? pose.eyeOpen;
      if (part.startsWith("lid"))
        return Math.min(1, Math.max(0, (0.33 - openness) / 0.21));
      if (part.startsWith("eye"))
        return opacity * Math.min(1, Math.max(0, (openness - 0.04) / 0.22));
      return opacity * irisCoverage(openness);
    };
  let hemLean = 0,
    hemSwing = 0;
  core.getDrawableVertices = function (index) {
    const native = original.call(this, index);
    if (!pose) return native;
    identify(index, native);
    const name = names.get(index);
    const alternate = attachments.vertices(index);
    if (alternate && overridden.has(name)) return alternate;
    const src = alternate ?? neutralHead.get(index) ?? native;
    let out = cache.get(index);
    if (!out || out.length !== src.length) {
      out = new Float32Array(src.length);
      cache.set(index, out);
    }
    const iris = irises.get(pupils.get(index));
    let gazeX = 0,
      gazeY = 0;
    if (iris) {
      const points = original.call(this, iris.index);
      for (let j = 0; j < points.length; j += 2) {
        gazeX += points[j] - iris.base[j];
        gazeY += points[j + 1] - iris.base[j + 1];
      }
      gazeX *= 2 / points.length;
      gazeY *= 2 / points.length;
    }
    if (eyeShift && /^(iris|pupil)[LR]$/.test(name)) {
      gazeX += eyeShift[0] / pixelsPerUnit;
      gazeY -= eyeShift[1] / pixelsPerUnit;
    }
    const eye =
      scowl && /^(eye|iris|pupil|lid|brow)[LR]$/.test(name)
        ? anchors["eye" + name.at(-1)]
        : null;
    const tilt = eye ? scowl * (name.endsWith("L") ? 1 : -1) * 0.155 : 0;
    const ex = Math.cos(tilt),
      ey = Math.sin(tilt);
    const rest = transforms.get(index);
    const flex = name !== "fringe" && dynamics?.parts.has(name);
    const sideHair = name === "hairL" || name === "hairR";
    const { dx, dy, sin, cos } = skull;
    for (let i = 0; i < src.length; i += 2) {
      let x = (src[i] + gazeX) * pixelsPerUnit + ox,
        y = oy - (src[i + 1] + gazeY) * pixelsPerUnit;
      if (eye) {
        const dx = x - eye[0],
          dy = y - eye[1];
        x = eye[0] + dx * ex - dy * ey;
        y = eye[1] + dx * ey + dy * ex;
      }
      if (!action && rest) [x, y] = rest(x, y);
      if (armPose?.[name]) [x, y] = armPose[name](x, y);
      if (flex) {
        dynamics.offset(name, x, y, delta);
        const f = sideHair
          ? Math.max(
              0,
              Math.min(
                1,
                (y - Math.max(anchors.eyeL[1], anchors.eyeR[1])) / scale,
              ),
            )
          : 1;
        const weight = f * f * (3 - 2 * f);
        x += delta[0] * weight;
        y += delta[1] * weight;
      }
      if (name === "skirt" && rig?.wardrobe?.hem)
        [x, y] = drape(rig.wardrobe.hem, x, y, hemLean, hemSwing);
      if (action) {
        const project = action[name] ?? action.head;
        const [px, py] = project(x, y);
        out[i] = (px - ox) / pixelsPerUnit;
        out[i + 1] = (oy - py) / pixelsPerUnit;
        continue;
      }
      const t = Math.max(0, Math.min(1, (fadeEnd - y) / (fadeEnd - fadeStart)));
      const w = (t * t * (3 - 2 * t)) / pixelsPerUnit;
      out[i] =
        (x - ox) / pixelsPerUnit + w * (dx + cos * (x - nx) - sin * (y - ny));
      out[i + 1] =
        (oy - y) / pixelsPerUnit + w * (-dy - sin * (x - nx) - cos * (y - ny));
    }
    return out;
  };
  const profile = installProfile(core);
  return {
    update(next, secondary, body, assets, clock, affect) {
      skull = headFrame(anchors, next);
      if (assets?.orientation)
        assets.orientation.body =
          assets.orientation.elapsed > 0 ? undefined : body;
      if (assets && !assets.orientation) assets.turnRest = false;
      profile.update(assets);
      farArm =
        Math.abs(body?.turn ?? 0) > 0.42 ? (body.turn > 0 ? "R" : "L") : "";
      armPose =
        !body && armMotion && Number.isFinite(clock)
          ? armMotion(clock, next, affect, next.armWeight ?? 1)
          : null;
      scowl = body?.expression?.scowl ?? next.scowl ?? 0;
      eyeShift = body?.eyeShift;
      hemLean = body?.lean ?? 0;
      hemSwing = body?.swing ?? 0;
      action = body ? actionTransforms(anchors, body, rig) : undefined;
      if (body?.armBlend && armMotion && Number.isFinite(clock)) {
        const free = armMotion(
          clock,
          next,
          affect,
          body.armBlend * (next.armWeight ?? 1),
        );
        for (const [key, apply] of Object.entries(free)) {
          const project = action[key];
          action[key] = (x, y) => apply(...project(x, y));
        }
      }
      if (!fitted && assets?.adjusted) fitted = fittedLayers(rig, assets);
      const swapsNow =
        body && !assets?.performer ? swaps(rig, body, assets) : {};
      overridden = new Set(Object.keys(swapsNow));
      const replacements = { ...fitted, ...swapsNow };
      if (assets?.performer) {
        hidden.clear();
        for (const name of Object.keys(rig.sprite))
          if (
            /^(neck|torso|skirt|accessory|(?:arm|upper|fore|shoulderCap|hand|elbowCap|hipCap|thigh|joint|calf|shoe)[LR])$/.test(
              name,
            )
          )
            hidden.add(name);
        outfitLayers = assets.performer(
          clock ?? 0,
          body,
          { ...next, skull, turnRest: assets.turnRest },
          affect,
          assets.stance,
        );
        for (const [key, mesh] of Object.entries(outfitLayers)) {
          hidden.delete(key);
          replacements[key] = mesh;
          overridden.add(key);
        }
      } else if (rig?.wardrobe?.strip && assets?.atlas != null) {
        connected ??= continuousRig(rig, assets.atlas);
        const surfaces = connected(
          body,
          armPose,
          next.breath,
          body ? undefined : skull,
        );
        hidden.clear();
        for (const name of [
          "skirt",
          "upperL",
          "upperR",
          "shoulderCapL",
          "shoulderCapR",
          "elbowCapL",
          "elbowCapR",
          "accessory",
        ])
          if (!surfaces[name]) hidden.add(name);
        for (const side of ["L", "R"])
          if (!swapsNow["hand" + side]) hidden.add("hand" + side);
        for (const [name, mesh] of Object.entries(surfaces)) {
          replacements[name] = mesh;
          overridden.add(name);
        }
      }
      generatedMouth = mouthMesh(
        rig,
        assets,
        body?.expression ?? {
          smile: next.parameters.ParamMouthForm ?? 0,
          frown: next.frown,
        },
        next.parameters.ParamMouthOpenY,
      );
      if (generatedMouth) replacements.mouth = generatedMouth;
      for (const side of ["L", "R"]) {
        const lash = rig && lashMesh(rig, assets, side);
        if (lash) replacements["lid" + side] = lash;
      }
      attachments.set(replacements);
      dynamics = secondary;
      pose = next;
    },
    dispose() {
      profile.dispose();
      unbindEyes();
      attachments.dispose();
      core.getDrawableVertices = original;
      if (originalOrders) core.getDrawableRenderOrders = originalOrders;
      if (originalOpacity) core.getDrawableOpacity = originalOpacity;
      cache.clear();
      transforms.clear();
    },
  };
}
