import * as T from "three";
import type { Model } from "./assembly";

export function makeBed(scene: T.Scene, model: Model | null) {
  const bed = model?.environment?.bed;
  if (!bed) return;
  const [x, y, z] = bed;
  const geometry = new T.PlaneGeometry(1, 1, 54, 36);
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const u = vertices.getX(i) + 0.5,
      v = vertices.getY(i) * 2;
    const edge = Math.cos((Math.min(1, Math.abs(v)) * Math.PI) / 2);
    const mound =
      (0.82 + 0.02 * Math.cos(u * Math.PI)) * (1 - u ** 5) * edge ** 0.38;
    const fold = 0.018 * Math.sin(u * 32 + v * 3) * edge;
    vertices.setXYZ(i, -0.42 + 1.87 * u, 0.695 + mound + fold, z - 0.855 * v);
  }
  geometry.computeVertexNormals();
  const cover = new T.Mesh(
    geometry,
    new T.MeshStandardMaterial({
      color: 0x9691d4,
      roughness: 0.96,
      side: T.DoubleSide,
    }),
  );
  cover.visible = false;
  scene.add(cover);
  return {
    center: new T.Vector3(0, 0.89, z),
    cover,
    lay(group: T.Group, flat: boolean, t: number) {
      for (const bone of group.children) {
        if (bone.name === "body:armL" || bone.name === "body:armR")
          bone.rotation.z = bone.name.endsWith("L") ? 0.52 : -0.52;
      }
      group.position.set(
        flat ? 0.56 : x + 0.06,
        y + (flat ? -0.073 : -0.068) + 0.004 * Math.sin(t * 1.58),
        z,
      );
      group.rotation.set(flat ? -0.46 : -1.12, 0, Math.PI / 2);
      group.scale.set(1, 1, 1);
      cover.scale.y = 1 + 0.005 * Math.sin(t * 1.58);
      cover.visible = true;
    },
  };
}
