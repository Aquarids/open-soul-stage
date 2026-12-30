import { facingAt } from "../../../../../src/modules/world/object-motion.mjs";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  modelBox,
  modelSpace,
} from "../../../../../src/modules/avatar/motion/model-space.mjs";
import type { Fixture } from "../../../../../src/modules/world/object-motion.mjs";
export type Model = {
  environment?: { skySteps?: number; bed?: [number, number, number] };
  objects?: Fixture[];
  layout?: { places: Record<string, { x: number; z: number }> };
  markers?: {
    room: string;
    name: string;
    at: [number, number, number];
    group?: string;
    width: number;
    height: number;
    yaw?: number;
  }[];
  wearing?: string;
  bodyCount?: number;
  parts: [
    string,
    string,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    string,
  ][];
  pivots?: Record<string, number>;
  indoor?: boolean;
  follow?: boolean;
  positions?: Record<string, [number, number, number]>;
};
export function assemble(
  model: Model,
  actor: boolean,
  scene: T.Scene,
  avatar: T.Group,
  rig: Record<string, T.Group>,
  geo: Map<string, T.BufferGeometry>,
  mats: Map<string, T.Material>,
) {
  const created: T.InstancedMesh[] = [];
  const batches = new Map<string, T.Mesh[]>();
  for (const [type, color, x, y, z, w, h, d, ry, rz, part] of model.parts) {
    const key = [type, w, h, d].join("/");
    if (!geo.has(key))
      geo.set(
        key,
        type === "ball"
          ? new T.SphereGeometry(0.5, 24, 16).scale(w, h, d)
          : type === "cone" || type === "cylinder"
            ? new T.CylinderGeometry(
                type === "cone" ? 0.32 : 0.5,
                0.5,
                1,
                24,
              ).scale(w, h, d)
            : new RoundedBoxGeometry(
                w,
                h,
                d,
                1,
                Math.min(0.019, w * 0.08, h * 0.08, d * 0.08),
              ),
      );
    const tag =
      (type === "glow" ? "glow" : "") +
      color +
      (!actor && /(^|\/)sky\./.test(part) ? ":" + part : "");
    if (!mats.has(tag))
      mats.set(
        tag,
        type === "glow"
          ? new T.MeshBasicMaterial({ color: "#" + color })
          : new T.MeshStandardMaterial({
              color: "#" + color,
              roughness: 0.75,
            }),
      );
    const partMesh = new T.Mesh(geo.get(key), mats.get(tag));
    partMesh.position.set(x, y, z);
    partMesh.rotation.set(0, ry, rz);
    const name = (actor ? "body:" : "room:") + part;
    if (!rig[name]) {
      const bone = (rig[name] = new T.Group());
      bone.name = name;
      if (actor)
        bone.position.y = part.startsWith("arm")
          ? 1
          : part.startsWith("leg")
            ? 0.61
            : part === "eyes"
              ? 1.37
              : part === "mouth"
                ? 1.23
                : 0;
      if (actor && model.pivots?.[part] !== undefined)
        bone.position.y = model.pivots[part];
      if (actor && part.startsWith("arm")) bone.position.x = x;
      (actor ? avatar : scene).add(bone);
    }
    partMesh.position.sub(rig[name].userData.base ?? rig[name].position);
    const batch = [key, tag, name].join("|");
    if (!batches.has(batch)) batches.set(batch, []);
    partMesh.name = name;
    batches.get(batch)!.push(partMesh);
  }
  for (const list of batches.values()) {
    const item = list[0],
      m = new T.InstancedMesh(item.geometry, item.material, list.length);
    list.forEach((v, i) => {
      v.updateMatrix();
      m.setMatrixAt(i, v.matrix);
    });
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = item.name;
    created.push(m);
  }
  for (const item of created) rig[item.name].add(item);
  return created;
}

export function sightLine(model: Model | null, rig: Record<string, T.Group>) {
  const blockers = new Map<T.Group, T.Box3>();
  for (const o of model?.objects ?? []) {
    const group = rig["room:" + o.group];
    if (group && o.group !== "root" && o.bounds)
      blockers.set(group, new T.Box3().setFromObject(group));
  }
  for (const [name, group] of Object.entries(rig))
    if (/(?:^room:|\/)(?:building\.|canopy\.|house:)/.test(name))
      blockers.set(group, new T.Box3().setFromObject(group));
  const ray = new T.Ray(),
    point = new T.Vector3();
  return (camera: T.Camera, target: T.Vector3) => {
    ray.origin.copy(camera.position);
    ray.direction.copy(target).sub(camera.position).normalize();
    const length = camera.position.distanceTo(target);
    for (const [group, box] of blockers) {
      group.visible = !(
        !box.containsPoint(target) &&
        ray.intersectBox(box, point) &&
        point.distanceTo(camera.position) < length - 0.35
      );
    }
  };
}

export const flatHeight = 2;
export const flatFocus = flatHeight * 0.56;
export const bedScale = 1.67 / flatHeight;

export function characterPlane() {
  const { viewHeight, pivot } = modelBox(0, 0, flatHeight);
  const width = (viewHeight * modelSpace.viewWidth) / modelSpace.viewHeight;
  const plane = new T.Mesh(
    new T.PlaneGeometry(width, viewHeight).translate(
      0,
      viewHeight * (pivot - 0.5),
      0,
    ),
    new T.MeshBasicMaterial({
      transparent: true,
      alphaTest: 0.045,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  plane.renderOrder = 3;
  return plane;
}
export function characterDirection(yaw: number, view: number) {
  return facingAt(yaw - view);
}
