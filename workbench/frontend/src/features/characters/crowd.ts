import * as T from "three";
import { assemble, type Model } from "./assembly";
import {
  sampleNpc,
  type NpcTrack,
} from "../../../../../src/modules/world/npc-motion.mjs";
type Joint = [string, number, number, number, string, number];
type Looks = {
  parts: Model["parts"];
  variants: Record<string, string>[];
  joints: Joint[];
};
export type Crowd = { models: Record<string, Looks>; tracks: NpcTrack[] };
function speech(text: string) {
  const lines = text.match(/.{1,16}/gu) ?? [text];
  const el = document.createElement("canvas");
  el.width = 48 + Math.min(16, Array.from(text).length) * 34;
  el.height = 32 + lines.length * 44;
  const ctx = el.getContext("2d")!;
  ctx.fillStyle = "#fff4df";
  ctx.beginPath();
  ctx.roundRect(0, 0, el.width, el.height, 25);
  ctx.fill();
  ctx.font = "600 32px sans-serif";
  ctx.fillStyle = "#202338";
  lines.forEach((s, i) => ctx.fillText(s, 23, 49 + i * 44));
  const map = new T.CanvasTexture(el);
  map.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(
    new T.SpriteMaterial({
      map,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  sprite.userData.ui = true;
  sprite.scale.set(el.width / 133, el.height / 133, 1);
  sprite.center.set(0.5, 0);
  return sprite;
}
export function townCrowd(
  scene: T.Scene,
  model: Model | null,
  geo: Map<string, T.BufferGeometry>,
  mats: Map<string, T.Material>,
  signal: AbortSignal,
) {
  const lots = model?.layout?.places;
  function create(track: NpcTrack, looks: Looks) {
    const rig: Record<string, T.Group> = {};
    const root = new T.Group();
    const colors = looks.variants[track.variant % looks.variants.length];
    const parts = looks.parts.map((p) => {
      const v = [...p] as Model["parts"][number];
      v[1] = colors[v[1]] ?? v[1];
      return v;
    });
    const meshes = assemble({ parts }, true, scene, root, rig, geo, mats);
    const distinct = new Map<T.Material, T.Material>();
    for (const item of meshes) {
      const base = item.material as T.Material;
      if (!distinct.has(base)) distinct.set(base, base.clone());
      item.material = distinct.get(base)!;
    }
    const joints = looks.joints.map(([part, x, y, z, op, rate]) => {
      const bone = rig["body:" + part];
      const pivot = new T.Group();
      pivot.position.set(x, y, z);
      root.add(pivot);
      pivot.add(bone);
      bone.position.sub(pivot.position);
      return { pivot, op, rate, y };
    });
    const height = Math.max(...parts.map((p) => p[3] + p[6] / 2));
    const shade = new T.Mesh(
      new T.CircleGeometry(0.4, 20),
      new T.MeshBasicMaterial({
        color: 0x382743,
        opacity: 0.23,
        transparent: true,
        depthWrite: false,
      }),
    );
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = 0.014;
    shade.scale.set(
      Math.max(0.9, ...parts.map((p) => p[5])),
      Math.max(1, ...parts.map((p) => p[7])),
      1,
    );
    root.add(shade);
    scene.add(root);
    let bubble: T.Sprite | undefined,
      lastText = "";
    const clear = () => {
      if (bubble) {
        root.remove(bubble);
        bubble.material.map?.dispose();
        bubble.material.dispose();
        bubble = undefined;
      }
    };
    function update(v: NpcTrack, time: number) {
      const p = sampleNpc(v, time);
      root.visible = !!p;
      if (!p) return;
      const lot = lots?.[v.room];
      root.position.set(
        p.position[0] + (lot?.x ?? 0),
        p.position[1],
        p.position[2] + (lot?.z ?? 0),
      );
      root.rotation.y = p.yaw;
      const stride = p.distance * 5.3;
      for (const { pivot, op, rate, y } of joints) {
        if (op === "roll") pivot.rotation.x = p.distance / rate;
        if (op === "look") pivot.rotation.y = Math.sin(time * 0.002) * rate;
        if (op === "pedal") {
          pivot.position.y = y + rate * Math.sin(stride);
          pivot.position.z = rate * Math.cos(stride);
        }
        if (op === "wave" || op === "swing") {
          pivot.rotation.x = p.moving ? Math.sin(stride) * rate : 0;
          pivot.rotation.z =
            op === "wave" && p.action === "wave"
              ? 2.36 + Math.sin(time * 0.009) * 0.38
              : 0;
        }
      }
      for (const mat of distinct.values()) {
        const fading = p.opacity < 1;
        if (mat.transparent !== fading) {
          mat.transparent = fading;
          mat.depthWrite = !fading;
          mat.needsUpdate = true;
        }
        mat.opacity = p.opacity;
      }
      shade.material.opacity = 0.23 * p.opacity;
      const line = v.line && v.line.until > time ? v.line.text : "";
      if (line !== lastText) {
        clear();
        lastText = line;
        if (line) {
          bubble = speech(line);
          bubble.position.y = height + 0.15;
          root.add(bubble);
        }
      }
    }
    function dispose() {
      clear();
      scene.remove(root);
      for (const mesh of meshes) mesh.dispose();
      for (const m of distinct.values()) m.dispose();
      shade.geometry.dispose();
      shade.material.dispose();
    }
    return { update, dispose };
  }
  const cast = new Map<string, ReturnType<typeof create>>();
  signal.addEventListener(
    "abort",
    () => {
      for (const v of cast.values()) v.dispose();
      cast.clear();
    },
    { once: true },
  );
  return (crowd: Crowd | undefined, time: number) => {
    if (model?.indoor) return;
    const keep = new Set<string>();
    if (crowd)
      for (const track of crowd.tracks) {
        const looks = crowd.models[track.asset];
        if (
          !looks ||
          time >= track.end ||
          time < track.start ||
          (lots && track.room !== "@town" && !lots[track.room])
        )
          continue;
        const key = track.id + ":" + track.start;
        keep.add(key);
        const player = cast.get(key) ?? create(track, looks);
        cast.set(key, player);
        player.update(track, time);
      }
    for (const [k, v] of cast)
      if (!keep.has(k)) {
        v.dispose();
        cast.delete(k);
      }
  };
}
