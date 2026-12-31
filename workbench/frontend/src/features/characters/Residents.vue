<script setup lang="ts">
import { computed, onBeforeUnmount } from "vue";
import { poseAt } from "./dailyMotion";
import LiveStage from "../avatar/LiveStage.vue";
import { modelPath, outfitPath } from "../avatar/api";
import { sceneStage, groundShadow } from "./sceneStage";
import {
  bedScale,
  characterPlane,
  characterDirection,
  flatHeight,
} from "./assembly";
import type { Town, Member } from "./community";
import * as T from "three";
import { reflexPose } from "../../../../../src/modules/avatar/motion/reflex.mjs";
import { sampleObject } from "../../../../../src/modules/world/object-motion.mjs";
const props = defineProps<{
  members: Pick<
    Member,
    | "id"
    | "name"
    | "room"
    | "state"
    | "gesture"
    | "impulse"
    | "asleep"
    | "trip"
    | "life"
  >[];
  contacts: Town["contacts"];
  preload?: boolean;
  speaker?: string;
  wind?: number;
  lip?: number;
  focus?: string;
  places?: Town["map"]["places"];
}>();
const emit = defineEmits<{ status: [msg: string] }>();
const live = computed(() =>
  props.contacts.filter(
    (c) =>
      c.form === "2d" &&
      c.model &&
      (props.preload || props.members.some((m) => m.id === c.id)),
  ),
);
const players = new Map<string, { perform: (name: string) => void }>();
function register(id: string, player: unknown) {
  if (player) players.set(id, player as InstanceType<typeof LiveStage>);
  else players.delete(id);
}
const performed = new Map<string, number>();
const surfaces = new Map<string, HTMLCanvasElement>();
const headings = new Map<
  string,
  {
    walking: boolean;
    elapsed: number;
    direction: "front" | "back" | "left" | "right";
  }
>();
function heading(id: string) {
  let value = headings.get(id);
  if (!value) {
    value = { walking: false, elapsed: 0, direction: "front" };
    headings.set(id, value);
  }
  return value;
}
function surface(id: string, canvas?: HTMLCanvasElement) {
  if (canvas) surfaces.set(id, canvas);
  else surfaces.delete(id);
}
const textures: T.Texture[] = [];
function tag(text: string, bg: string, w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.height = 128;
  canvas.width = Math.round((canvas.height * w) / h);
  const c = canvas.getContext("2d")!;
  c.fillStyle = bg;
  c.beginPath();
  c.roundRect(4, 4, canvas.width - 8, 120, 26);
  c.fill();
  c.fillStyle = "#fff6df";
  c.font = "bold 72px sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, canvas.width / 2, 66, canvas.width - 36);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  textures.push(map);
  const sprite = new T.Sprite(
    new T.SpriteMaterial({ map, transparent: true, depthWrite: false }),
  );
  sprite.userData.ui = true;
  sprite.scale.set(w, h, 1);
  return sprite;
}

const clearTextures = () => textures.splice(0).forEach((v) => v.dispose());
onBeforeUnmount(clearTextures);
function attach(
  { scene, camera, resident, bed }: ReturnType<typeof sceneStage>,
  signal: AbortSignal,
) {
  signal.addEventListener("abort", clearTextures, { once: true });
  const cast = new Map<
    string,
    {
      version: string;
      frame?: ReturnType<typeof sampleObject>;
      body: T.Group;
      bones: Record<string, T.Group>;
      label: T.Sprite;
      flat?: ReturnType<typeof characterPlane>;
    }
  >();
  async function add(id: string, name: string, version: string) {
    const body = new T.Group(),
      bones: Record<string, T.Group> = {},
      label = tag(
        name,
        "#12162bd9",
        T.MathUtils.clamp(0.16 * Array.from(name).length + 0.18, 0.72, 1.7),
        0.264,
      );
    const player = { body, bones, label, version } as NonNullable<
      ReturnType<typeof cast.get>
    >;
    cast.set(id, player);
    scene.add(body, label);
    body.add(groundShadow());
    body.userData.actor = id;
    label.userData.actor = id;
    if (props.contacts.find((c) => c.id === id)?.form === "2d") return;
    try {
      const { model } = await (
        await fetch("/api/community?actor=" + id, { signal })
      ).json();
      if (signal.aborted || cast.get(id) !== player) return;
      if (!model) throw Error();
      resident(model, body, bones);
    } catch {
      if (!signal.aborted)
        emit("status", name + " 的形象未就绪，请关联 3D 皮肤");
    }
  }

  function draw(now: number, dt: number, ms: number) {
    const residents = props.members;
    if (bed) bed.cover.visible = false;
    for (const obj of cast.values())
      obj.body.visible = obj.label.visible = false;
    for (const m of residents) {
      const contact = props.contacts.find((c) => c.id === m.id);
      const version = [
        m.name,
        contact?.form,
        contact?.form === "3d" ? contact.wearing : "",
      ].join(":");
      const previous = cast.get(m.id);
      if (previous && previous.version !== version) {
        previous.body.removeFromParent();
        previous.label.removeFromParent();
        previous.body.traverse((o) => {
          if (o instanceof T.InstancedMesh) o.dispose();
          else if (o instanceof T.Mesh) {
            o.geometry.dispose();
            o.material.dispose();
          }
        });
        previous.label.material.dispose();
        previous.label.material.map?.dispose();
        previous.flat?.material.map?.dispose();
        cast.delete(m.id);
      }
      if (!cast.has(m.id)) void add(m.id, m.name, version);
      const entry = cast.get(m.id)!,
        { body, bones, label } = entry;
      const canvas2d = surfaces.get(m.id);
      if (canvas2d && !entry.flat) {
        const texture = new T.CanvasTexture(canvas2d);
        texture.colorSpace = T.SRGBColorSpace;
        texture.generateMipmaps = false;
        texture.minFilter = T.LinearFilter;
        textures.push(texture);
        entry.flat = characterPlane();
        entry.flat.material.map = texture;
        body.add(entry.flat);
      }
      if (entry.flat?.material.map) {
        entry.flat.material.map.needsUpdate = true;
        entry.flat.visible = !!canvas2d;
      }
      const sample = sampleObject(m.trip?.path ?? m.state, ms),
        time = now * 0.001 + (m.id.charCodeAt(0) % 7);
      entry.frame = sample;
      const h = heading(m.id);
      h.walking = sample.moving;
      h.elapsed = sample.moving ? h.elapsed + dt : 0;
      if (
        entry.flat &&
        canvas2d &&
        entry.flat.material.map?.image !== canvas2d
      ) {
        entry.flat.material.map!.image = canvas2d;
      }
      const available =
        props.contacts.find((c) => c.id === m.id)?.form === "2d"
          ? !!canvas2d
          : Object.keys(bones).length > 0;
      body.visible = label.visible = available;
      body.position.fromArray(sample.position);
      const lot = !m.trip ? props.places?.[m.room] : null;
      if (lot) {
        body.position.x += lot.x;
        body.position.z += lot.z;
      }
      body.position.y -= 0.46 * sample.sit;
      body.rotation.set(0, sample.yaw, 0);
      const angle = Math.atan2(
        camera.position.x - body.position.x,
        camera.position.z - body.position.z,
      );
      h.direction = characterDirection(sample.yaw, angle);
      if (entry.flat) entry.flat.rotation.y = angle - sample.yaw;
      label.position.copy(body.position);
      label.position.y += entry.flat ? flatHeight + 0.34 : 2.12;
      label.material.opacity = m.id === props.focus ? 1 : 0.78;
      const impulse =
        m.impulse && !entry.flat && !m.asleep
          ? reflexPose(m.impulse, (ms - m.impulse.at) / 1000)
          : null;
      const gesture = m.gesture && ms - m.gesture.at < 2350 ? m.gesture : null;
      if (gesture && players.has(m.id) && performed.get(m.id) !== gesture.at) {
        players.get(m.id)?.perform(gesture.id);
        performed.set(m.id, gesture.at);
      }
      const amount = gesture
        ? Math.sin(Math.PI * Math.min(1, (ms - gesture.at) / 2350))
        : 0;
      if (gesture?.id === "jump" && !entry.flat)
        body.position.y += amount * 0.39;
      body.rotation.z =
        !entry.flat && gesture?.id === "cute"
          ? 0.09 * amount
          : (impulse?.roll ?? 0) * 0.09;
      if (impulse) {
        body.rotation.x = -impulse.pitch * 0.09;
        body.rotation.y += impulse.yaw * 0.23;
      }
      const work = m.life?.activity;
      const motion =
        work?.started && !sample.moving && !m.asleep && !gesture
          ? poseAt(work.kind, time)
          : null;
      if (motion && !entry.flat) {
        body.rotation.x += motion.nod;
        body.rotation.z += motion.tilt;
      }
      const swing = sample.moving ? Math.sin(time * 9) * 0.47 : 0;
      for (const [key, bone] of Object.entries(bones)) {
        const part = key.slice(5),
          side = part.endsWith("R") ? 1 : -1;
        if (part.startsWith("leg"))
          bone.rotation.x = side * swing - 1.5 * sample.sit;
        if (part.startsWith("arm")) {
          bone.scale.y = 1;
          bone.rotation.set(0, 0, 0);
        }
        if (part.startsWith("arm"))
          bone.rotation.x = motion
            ? -(side > 0 ? motion.right : motion.left)
            : -side * swing * 0.72 -
              0.38 * sample.sit +
              0.07 * Math.sin(time * 2);
        if (part === "closed" || part === "eyes")
          bone.visible =
            (part === "closed") ===
            (m.asleep || time % 4 < 0.16 || (impulse?.left ?? 1) < 0.5);
        if (part === "mouth")
          bone.scale.y =
            props.speaker === m.id
              ? Math.max(0.15, (props.lip ?? 0) * 1.22)
              : 0.18 + (impulse?.smile ?? 0) * 0.6 + (impulse?.open ?? 0);
      }
      if (!entry.flat && gesture) {
        if (
          gesture.id === "wink" &&
          bones["body:closed"] &&
          bones["body:eyes"] &&
          amount > 0.8
        ) {
          bones["body:closed"].visible = true;
          bones["body:eyes"].visible = false;
        }
        if (gesture.id === "cute" || gesture.id === "hush") {
          for (const k of ["body:armL", "body:armR"])
            if (bones[k] && (k.endsWith("R") || gesture.id === "cute"))
              bones[k].rotation.x -= amount * 1.95;
        }
        if (gesture.id === "smile" && bones["body:mouth"])
          bones["body:mouth"].scale.y += amount * 0.72;
      }
      body.scale.y = 1 + 0.004 * Math.sin(time * 3);
      const lying = !!(bed && m.asleep);
      entry.flat?.scale.setScalar(lying ? bedScale : 1);
      for (const c of body.children) if (c.userData.shadow) c.visible = !lying;
      if (lying) {
        h.direction = "front";
        h.walking = false;
        if (entry.flat) entry.flat.rotation.y = 0;
        if (bones["body:eyes"]) bones["body:eyes"].visible = false;
        if (bones["body:closed"]) bones["body:closed"].visible = true;
        bed.lay(body, !!entry.flat, now * 0.001);
        label.visible = false;
      }
    }
  }
  return { draw, cast };
}
defineExpose({ attach });
</script>
<template>
  <div class="sources">
    <LiveStage
      resident
      v-for="a in live"
      :ref="(p) => register(a.id, p)"
      :key="
        [
          a.id,
          a.model!.version,
          a.selected?.id,
          a.look?.whole,
          a.look?.profile?.id,
          a.look?.rear?.id,
          a.look?.sheets?.map((v) => v.id).join(),
        ].join(':')
      "
      :daily-task="members.find((m) => m.id === a.id)?.life?.activity"
      :scene-wind="wind"
      :asleep="members.find((m) => m.id === a.id)?.asleep"
      :world="a.look"
      :affect="a.affect"
      :reaction="members.find((m) => m.id === a.id)?.impulse"
      :world-url="'/api/profiles/' + a.id + '/world'"
      :url="outfitPath(a.id, a.selected) || modelPath(a.id, a.model!)"
      :spatial-heading="heading(a.id)"
      :lip="speaker === a.id ? (lip ?? 0) : 0"
      :speaking="speaker === a.id"
      @surface="(v) => surface(a.id, v)"
      @status="emit('status', $event)"
    />
  </div>
</template>
<style scoped>
.sources {
  position: absolute;
  left: -2000px;
  top: 0;
  width: 640px;
  height: 800px;
  pointer-events: none;
}
</style>
