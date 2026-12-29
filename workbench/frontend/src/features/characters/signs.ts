import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Model } from "./assembly";

export function installSigns(
  model: Model,
  scene: T.Scene,
  rig: Record<string, T.Group>,
  signal: AbortSignal,
) {
  const maps = new Set<T.Texture>();
  function plate(
    parent: T.Object3D,
    text: string,
    w: number,
    h: number,
    color: string,
    position: number[],
    yaw: number,
    reverse = false,
  ) {
    const root = new T.Group();
    root.position.fromArray(position);
    root.rotation.y = yaw;
    parent.add(root);
    const depth = Math.min(0.22, h * 0.26);
    const backing = new T.Mesh(
      new RoundedBoxGeometry(w, h, depth, 2, depth * 0.32),
      new T.MeshStandardMaterial({ color, roughness: 0.68 }),
    );
    root.add(backing);
    const canvas = document.createElement("canvas");
    canvas.height = 192;
    canvas.width = Math.round((canvas.height * w) / h);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, 192);
    ctx.strokeStyle = "#e8b97d";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(9, 9, canvas.width - 18, 174, 16);
    ctx.stroke();
    ctx.fillStyle = "#fff3d6";
    ctx.font = "bold 112px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(text, canvas.width / 2, 103, canvas.width - 72);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    maps.add(map);
    const face = new T.Mesh(
      new T.PlaneGeometry(w - depth * 0.58, h - depth * 0.58),
      new T.MeshBasicMaterial({
        map,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      }),
    );
    face.position.z = depth / 2 + 0.003;
    root.add(face);
    if (reverse) {
      const back = face.clone();
      back.rotation.y = Math.PI;
      back.position.z = -face.position.z;
      root.add(back);
    }
    return root;
  }
  for (const o of model.objects ?? []) {
    if (!o.label) continue;
    const group = rig["room:" + o.group];
    if (!group) continue;
    const yaw = o.yaw == null ? 0 : o.yaw + Math.PI;
    const position = new T.Vector3(...o.label).sub(group.position);
    const width = T.MathUtils.clamp(
      0.43 * Array.from(o.name).length + 0.74,
      1.9,
      3.6,
    );
    plate(group, o.name, width, 0.63, "#512f31", position.toArray(), yaw);
  }
  for (const m of model.markers ?? []) {
    const group = m.group && rig["room:" + m.group];
    if (group) group.userData.room = m.room;
    const sign = plate(
      group || scene,
      m.name,
      m.width,
      m.height,
      group ? "#24465a" : "#7b3927",
      m.at,
      m.yaw ?? 0,
      !group,
    );
    sign.userData.room = m.room;
  }
  signal.addEventListener("abort", () => maps.forEach((map) => map.dispose()), {
    once: true,
  });
}
