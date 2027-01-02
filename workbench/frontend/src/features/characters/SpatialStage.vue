<script setup lang="ts">
import { poseAt } from "./dailyMotion";
import { cameraDirector } from "./cameraDirector";
import { onMounted, onBeforeUnmount, ref, watch } from "vue";
import * as T from "three";
import Residents from "./Residents.vue";
const peers = ref<InstanceType<typeof Residents>>();
import { sceneStage, groundShadow, followView } from "./sceneStage";
import {
  bedScale,
  characterPlane,
  characterDirection,
  flatFocus,
  flatHeight,
  type Model,
} from "./assembly";
import { reflexPose } from "../../../../../src/modules/avatar/motion/reflex.mjs";
import { sampleObject } from "../../../../../src/modules/world/object-motion.mjs";
import type { World } from "./environment";
import type { VideoFrameSink } from "./videoRecording";
import { rainSound } from "./rain";
const props = defineProps<{
  world: World;
  playingBoard?: boolean;
  recordFrame?: VideoFrameSink;
  owner: string;
  texture?: HTMLCanvasElement;
  action?: { name: string; at: number };
  heading?: {
    direction: "front" | "back" | "left" | "right";
    walking: boolean;
    elapsed: number;
    camera?: {
      room: string;
      angle: number;
      elev: number;
      radius: number;
      wide: boolean;
      cinematic?: boolean;
    };
  };
  lip: number;
  dark: boolean;
  quiet: boolean;
}>();
const emit = defineEmits<{ status: [message: string] }>();
const thought = ref<HTMLDivElement>();
const host = ref<HTMLDivElement>(),
  error = ref("");
const abort = new AbortController();
const audio = rainSound();
let dispose = () => {};
let capture = () => null as string | null;
let loaded!: (ok: boolean) => void;
const finished = new Promise<boolean>((r) => (loaded = r));
let photo: ReturnType<typeof sceneStage>["photo"] | undefined;
defineExpose({
  photo: () => photo?.(),
  sample: (kind: string) => (kind === "sight" ? capture() : null),
  ready: async () => (await finished) && (await changing),
});
let changing = Promise.resolve(true);
let updateClothes: ((wearing: string) => Promise<boolean>) | undefined;
let request: AbortController | undefined;
watch(
  () => props.world.wearing,
  (name) => {
    if (updateClothes && name) changing = updateClothes(name);
  },
);
const wide = ref(false);
const cinematic = ref(false);
let changeCamera = (_mode?: string) => {};
onBeforeUnmount(() => {
  loaded(false);
  abort.abort();
  request?.abort();
  dispose();
});
onMounted(async () => {
  try {
    const res = await fetch(
      "/api/profiles/" +
        props.owner +
        "/dimensions?render" +
        (props.world.dimension === "2d" && props.world.asleep
          ? "&sleepRoom"
          : ""),
      { signal: abort.signal },
    );
    if (!res.ok) throw Error();
    const data: { model: Model | null; scene: Model | null } = await res.json();
    if (!host.value) return;
    const el = host.value;
    const stage = sceneStage(el, data.scene, abort.signal, audio);
    const others = peers.value!.attach(stage, abort.signal);
    const {
      scene,
      camera: cam,
      gl,
      resize,
      geo,
      mats,
      rig,
      resident,
      dress,
      atmosphere,
      orbit,
    } = stage;
    const avatar = new T.Group();
    scene.add(avatar);
    const shadow = groundShadow();
    avatar.add(shadow);
    const hybrid = props.world.form === "2d";
    const indoor = !!data.scene?.indoor;
    const billboard = new T.Group();
    const flat = characterPlane(),
      flatMaterial = flat.material;
    flat.visible = false;
    flat.renderOrder = 3;
    if (hybrid) {
      scene.add(billboard);
      billboard.add(flat);
    } else if (data.model) {
      const model = data.model;
      let clothes = resident(model, avatar, rig);
      let shown = model.wearing;
      updateClothes = async (name) => {
        request?.abort();
        if (shown === name) return true;
        const pending = new AbortController();
        request = pending;
        try {
          const response = await fetch(
            "/api/profiles/" +
              props.owner +
              "/dimensions?outfit=" +
              encodeURIComponent(name),
            { signal: pending.signal, cache: "no-store" },
          );
          if (!response.ok) throw Error();
          const next: Model = await response.json();
          if (pending.signal.aborted || name !== props.world.wearing)
            return false;
          if (next.wearing !== name || !next.parts?.length) throw Error();
          const replacement = dress(next, avatar, rig);
          for (const item of clothes) {
            item.removeFromParent();
            item.dispose();
          }
          clothes = replacement;
          shown = name;
          return true;
        } catch {
          if (!pending.signal.aborted)
            emit("status", "未能加载新衣服，已保留原来的画面。");
          return false;
        }
      };
      if (props.world.wearing && shown && shown !== props.world.wearing)
        changing = updateClothes(props.world.wearing);
    }
    const headPoint = new T.Vector3(),
      footPoint = new T.Vector3();
    const crown = hybrid
      ? flatHeight
      : new T.Box3().setFromObject(avatar).max.y;
    function positionThought(lift: number) {
      const anchor = thought.value;
      if (!anchor) return;
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h || !Number.isFinite(crown)) return;
      headPoint
        .set(0, crown + lift, 0)
        .applyMatrix4(avatar.matrixWorld)
        .project(cam);
      footPoint.copy(avatar.position).project(cam);
      const x = ((1 + headPoint.x) * w) / 2,
        top = ((1 - headPoint.y) * h) / 2;
      const size = Math.max(0, ((footPoint.y - headPoint.y) * h) / 2);
      const bubbleWidth = anchor.offsetWidth;
      const minY = Math.min(h * 0.3, w < 620 ? 120 : 94);
      const gap = Math.min(size * (hybrid ? 0.135 : 0.216) + 9, w * 0.25);
      const flip = x + gap + bubbleWidth > w - 14 && x > w / 2;
      const left = T.MathUtils.clamp(
        flip ? x - gap - bubbleWidth : x + gap,
        14,
        Math.max(14, w - bubbleWidth - 14),
      );
      const y = T.MathUtils.clamp(
        top + size * 0.103 - anchor.offsetHeight,
        minY,
        Math.max(minY, h - anchor.offsetHeight - 108),
      );
      anchor.classList.toggle("flipped", flip);
      anchor.style.transform =
        "translate3d(" + left.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
      anchor.style.visibility =
        headPoint.z > 1 || headPoint.z < -1 || x < 0 || x > w
          ? "hidden"
          : "visible";
    }
    let motionTime = 0;
    if (!data.scene) {
      const base = new T.Mesh(
        new T.CylinderGeometry(3.15, 3.28, 0.17, 64),
        new T.MeshStandardMaterial({ color: 0x57678a }),
      );
      base.position.y = -0.085;
      base.receiveShadow = true;
      scene.add(base);
    }
    const points = data.scene?.positions ?? {},
      dest = new T.Vector3();
    let angle = followView.theta,
      elev = followView.pitch,
      radius = data.scene ? followView.distance : 4.3,
      drag: number[] | undefined;
    const saved = props.heading?.camera;
    cinematic.value = !!(props.world.cameraProgram && saved?.cinematic);
    const director = cameraDirector();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lastSpoken = -Infinity;
    if (saved && saved.room === props.world.location) {
      angle = saved.angle;
      elev = saved.elev;
      radius = saved.radius;
      wide.value = saved.wide;
    }
    const position = () =>
      dest.fromArray(
        points[props.world.destination ?? "center"] ??
          (
            {
              left: [-1.2, 0, 0],
              right: [1.2, 0, 0],
              far: [0, 0, -1],
              near: [0, 0, 1],
            } as Record<string, number[]>
          )[props.world.destination ?? "center"] ?? [0, 0, 0],
      );
    avatar.position.copy(position());
    let goal = radius,
      goalElev = elev;
    changeCamera = (mode) => {
      cinematic.value = mode === "auto";
      if (cinematic.value) {
        wide.value = false;
        return;
      }
      wide.value = mode ? mode === "wide" : !wide.value;
      goal = wide.value
        ? indoor
          ? 10
          : Math.max(13, 19 / Math.max(0.65, cam.aspect))
        : data.scene
          ? followView.distance
          : 4.3;
      goalElev = wide.value ? 0.43 : followView.pitch;
      angle = wide.value ? 0.37 : followView.theta;
    };
    const canvas = gl.domElement;
    canvas.style.touchAction = "none";
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      drag = [angle, elev, e.clientX, e.clientY];
    };
    canvas.onlostpointercapture = () => (drag = undefined);
    canvas.onpointermove = (e) => {
      if (drag) {
        if (Math.hypot(e.clientX - drag[2], e.clientY - drag[3]) > 4)
          cinematic.value = false;
        angle = drag[0] - (e.clientX - drag[2]) * 0.006;
        goalElev = elev = T.MathUtils.clamp(
          drag[1] + (e.clientY - drag[3]) * 0.005,
          0.08,
          1.48,
        );
      }
    };
    canvas.onwheel = (e) => {
      e.preventDefault();
      cinematic.value = false;
      goal = radius = T.MathUtils.clamp(
        radius * Math.exp(e.deltaY * 0.001),
        3,
        indoor ? 13 : 26,
      );
    };
    capture = () => {
      if (props.playingBoard && el.clientWidth > 600) {
        cam.updateMatrixWorld();
        const at = avatar.position.clone().project(cam);
        const offset = T.MathUtils.clamp((0.55 - at.x) * 0.5, -0.55, 0.55);
        cam.projectionMatrix.elements[8] -= offset * 2;
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      gl.render(scene, cam);
      const thumb = document.createElement("canvas");
      const f = Math.min(1, 960 / Math.max(canvas.width, canvas.height));
      thumb.width = canvas.width * f;
      thumb.height = canvas.height * f;
      const c = thumb.getContext("2d")!;
      c.fillStyle = "#ab8cb4";
      c.fillRect(0, 0, thumb.width, thumb.height);
      c.drawImage(canvas, 0, 0, thumb.width, thumb.height);
      return thumb.toDataURL("image/jpeg", 0.8);
    };
    const tracking = new T.Vector3();
    let firstView = true;
    let last = 0,
      frame = 0;
    function render(now: number) {
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      const t = now * 0.001;
      const sleeping = props.world.asleep;
      const lying = sleeping && stage.bed;
      shadow.visible = !lying;
      avatar.rotation.x = 0;
      billboard.rotation.set(0, 0, 0);
      const age = (now - (props.action?.at ?? 0)) * 0.001;
      const action =
        age < 2.6 && props.action?.name !== "idle"
          ? (props.action?.name ?? "")
          : (props.world.stance ?? "");
      const wave = /挥手|招手|greet|cute|卖萌/.test(action),
        dance = /dance|跳舞/.test(action);
      const impulse = props.world.shared?.impulse;
      const reaction =
        !hybrid && !sleeping && impulse
          ? reflexPose(
              impulse,
              (props.world.clock.now +
                (now - props.world.clock.received) *
                  (props.world.clock.rate ?? 1) -
                impulse.at) /
                1000,
            )
          : null;
      const blink =
        sleeping ||
        (reaction?.left ?? 1) < 0.5 ||
        t % 3.82 < 0.13 ||
        (/微笑|害羞|smile|wink/.test(action) && age < 1.2);
      const lift =
        /跳跃|jump/.test(action) && age < 0.86
          ? 0.31 * Math.sin((Math.PI * age) / 0.86)
          : 0;
      if (rig["body:root"])
        for (const k of Object.keys(rig))
          if (k.startsWith("body:")) {
            const obj = rig[k];
            if (!obj.userData.base) obj.userData.base = obj.position.clone();
            obj.position.y = obj.userData.base.y + lift;
            if (
              k === "body:head" ||
              k === "body:eyes" ||
              k === "body:mouth" ||
              k === "body:closed"
            )
              obj.position.y += /点头|害羞/.test(action)
                ? -0.042 * Math.abs(Math.sin(age * 4))
                : 0;
            if (k.startsWith("body:arm"))
              obj.rotation.z =
                (k.endsWith("L") ? -1 : 1) *
                (dance
                  ? 0.87 + 0.56 * Math.sin(t * 6)
                  : wave && k.endsWith("R")
                    ? 2.26 + 0.34 * Math.sin(t * 10)
                    : /stretch|伸懒腰/.test(action)
                      ? 1.65
                      : 0);
          }
      avatar.rotation.z = dance
        ? 0.092 * Math.sin(6 * t)
        : (reaction?.roll ?? 0) * 0.09;
      avatar.rotation.x = -(reaction?.pitch ?? 0) * 0.09;
      const aim = position(),
        dist = avatar.position.distanceTo(aim);
      const moving = !sleeping && dist > 0.012;
      const state = props.world.objectState;
      const motion = state
        ? sampleObject(
            state,
            state.serverNow +
              Math.max(0, now - props.world.clock.received) *
                (props.world.clock.rate ?? 1),
          )
        : null;
      const yaw =
        motion?.yaw ??
        (moving
          ? Math.atan2(aim.x - avatar.position.x, aim.z - avatar.position.z)
          : { front: 0, back: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 }[
              props.world.facing ?? "front"
            ]);
      const delta = yaw - avatar.rotation.y;
      avatar.rotation.y +=
        Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 11));
      const stride = motion ? motion.moving : moving && Math.cos(delta) > 0.65;
      if (motion) {
        avatar.position.fromArray(motion.position);
        avatar.position.y -= (data.model?.pivots?.legR ?? 0.46) * motion.sit;
        avatar.rotation.y = motion.yaw + (reaction?.yaw ?? 0) * 0.23;
      } else if (stride)
        avatar.position.lerp(aim, Math.min(1, (dt * 1.27) / dist));
      if (hybrid) {
        const source = props.texture;
        flat.visible = !!source;
        flat.scale.setScalar(lying ? bedScale : 1);
        if (source && flatMaterial.map?.image !== source) {
          flatMaterial.map?.dispose();
          const map = new T.CanvasTexture(source);
          map.colorSpace = T.SRGBColorSpace;
          map.minFilter = T.LinearFilter;
          map.generateMipmaps = false;
          flatMaterial.map = map;
          flatMaterial.needsUpdate = true;
        }
        if (flatMaterial.map) flatMaterial.map.needsUpdate = true;
        billboard.position.copy(avatar.position);
        billboard.rotation.y = Math.atan2(
          cam.position.x - avatar.position.x,
          cam.position.z - avatar.position.z,
        );
        if (props.heading) {
          props.heading.direction = characterDirection(
            yaw,
            billboard.rotation.y,
          );
          motionTime = stride ? motionTime + dt : 0;
          props.heading.walking = stride;
          props.heading.elapsed = motionTime;
        }
      }
      const task = props.world.shared?.life?.activity;
      const daily =
        task?.started && !sleeping && !stride && !wave && !dance
          ? poseAt(task.kind, t)
          : null;
      if (daily && !hybrid) {
        avatar.rotation.x += daily.nod;
        avatar.rotation.z += daily.tilt;
      }
      const swing = stride ? Math.sin(t * 9) * 0.46 : 0;
      for (const [key, bone] of Object.entries(rig)) {
        const part = key.slice(5);
        if (key === "room:foam") bone.position.x = Math.sin(t * 1.57) * 0.049;
        if (!key.startsWith("body:")) continue;
        if (part === "mouth")
          bone.scale.y = Math.max(
            0.01,
            sleeping
              ? 0
              : Math.max(
                  props.lip * 1.35,
                  (reaction?.smile ?? 0) * 0.6 + (reaction?.open ?? 0),
                ),
          );
        if (part === "eyes" || part === "closed")
          bone.visible = (part === "closed") === !!blink;
        if (part.startsWith("leg"))
          bone.rotation.x =
            (part === "legL" ? swing : -swing) - 1.49 * (motion?.sit ?? 0);
        if (part.startsWith("arm")) {
          bone.scale.y = 1;
          bone.rotation.y = 0;
          bone.rotation.x = daily
            ? -(part === "armL" ? daily.left : daily.right)
            : -0.48 * (motion?.sit ?? 0) +
              (part === "armL" ? -swing : swing) * 0.74 +
              0.07 * Math.sin(t * 2);
        }
        if (part === "tail") bone.rotation.x = 0.12 * Math.sin(t * 2);
        if (part === "hair") bone.rotation.z = 0.023 * Math.sin(t * 2);
      }
      others.draw(
        now,
        dt,
        (state?.serverNow ?? Date.now()) +
          Math.max(0, now - props.world.clock.received) *
            (props.world.clock.rate ?? 1),
      );
      stage.updateFixtures(
        () => props.world.roomValues ?? motion?.values,
        (id) =>
          id === props.owner
            ? { body: avatar, bones: rig, frame: motion }
            : others.cast.get(id),
        props.world.shared ? undefined : props.owner,
      );
      avatar.scale.y = 1 + 0.004 * Math.sin(3 * t);
      radius += (goal - radius) * (1 - Math.exp(-dt * 6));
      elev += (goalElev - elev) * (1 - Math.exp(-dt * 6));
      if (lying) {
        if (props.heading) {
          props.heading.walking = false;
          props.heading.direction = "front";
        }
        lying.lay(hybrid ? billboard : avatar, hybrid, t);
      }
      if (props.lip > 0.045) lastSpoken = now;
      const program =
        cinematic.value && !props.playingBoard && props.world.cameraProgram;
      if (program) {
        const lens = {
          theta: angle,
          pitch: elev,
          distance: lying ? radius * 0.57 : radius,
        };
        director.update(
          program,
          {
            id: props.owner,
            position: avatar.position,
            yaw,
            seated: motion?.sit ?? 0,
            flat: hybrid,
            moving: stride,
            speaking: now - lastSpoken < 1200,
            active:
              !!daily || wave || dance || !!motion?.reach || !!motion?.drink,
            bed: lying ? lying.center : undefined,
          },
          others.cast,
          tracking,
          lens,
          dt,
          cam.aspect,
          reduced,
          firstView,
        );
        firstView = false;
        angle = lens.theta;
        radius = goal = lying ? lens.distance / 0.57 : lens.distance;
        elev = goalElev = lens.pitch;
        orbit(tracking, lens.distance, angle, elev);
      } else {
        director.reset();
        const target = lying
          ? lying.center
          : avatar.position.clone().setY(hybrid ? flatFocus : 1.02);
        tracking.lerp(target, firstView ? 1 : 1 - Math.exp(-6 * dt));
        firstView = false;
        orbit(
          tracking,
          lying ? radius * 0.57 : radius,
          angle,
          lying ? Math.max(0.37, elev) : elev,
        );
      }
      atmosphere(
        props.world,
        tracking,
        dt,
        props.world.clock.now +
          Math.max(0, now - props.world.clock.received) *
            (props.world.clock.rate ?? 1),
        props.dark || !!sleeping,
        props.quiet,
        props.world.shared?.notices,
        props.world.shared?.crowd,
      );
      cam.updateProjectionMatrix();
      if (props.playingBoard && el.clientWidth > 600) {
        cam.updateMatrixWorld();
        const at = avatar.position.clone().project(cam);
        const offset = T.MathUtils.clamp((0.55 - at.x) * 0.5, -0.55, 0.55);
        cam.projectionMatrix.elements[8] -= offset * 2;
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      }
      stage.renderOutput(
        undefined,
        hybrid && !flat.visible ? undefined : props.recordFrame,
      );
      positionThought(hybrid ? 0 : lift);
      frame = requestAnimationFrame(render);
    }
    dispose = () => {
      if (props.heading)
        props.heading.camera = {
          room: props.world.location,
          angle,
          elev,
          radius,
          wide: wide.value,
          cinematic: cinematic.value,
        };
      cancelAnimationFrame(frame);
      resize.disconnect();
      scene.traverse((obj) => {
        if (obj instanceof T.InstancedMesh) obj.dispose();
        if (
          obj instanceof T.Mesh ||
          obj instanceof T.Points ||
          obj instanceof T.Sprite
        ) {
          obj.geometry.dispose();
          obj.material.dispose();
        }
      });
      for (const item of geo.values()) item.dispose();
      for (const mat of mats.values()) mat.dispose();
      flatMaterial.map?.dispose();
      flat.geometry.dispose();
      flatMaterial.dispose();

      gl.dispose();
      canvas.remove();
    };
    render(performance.now());
    photo = stage.photo;
    loaded(true);
  } catch {
    loaded(false);
    if (!abort.signal.aborted)
      error.value = "3D 场景未能打开，请检查 WebGL 或切回 2D。";
  }
});
</script>
<template>
  <div ref="host" class="spatial">
    <Residents
      ref="peers"
      :wind="(world.nature?.wind ?? 1) * (world.place.indoor ? 0.24 : 1)"
      :members="world.companions ?? []"
      :contacts="world.companions?.map((m) => m.contact) ?? []"
      @status="emit('status', $event)"
    />
    <div v-if="$slots.thought" ref="thought" class="spatial-thought">
      <slot name="thought" />
    </div>
    <select
      v-if="world.cameraProgram"
      class="camera"
      aria-label="镜头模式"
      :value="cinematic ? 'auto' : wide ? 'wide' : 'close'"
      @pointerdown.stop
      @change="changeCamera(($event.target as HTMLSelectElement).value)"
    >
      <option value="close">角色近景</option>
      <option value="wide">场景全景</option>
      <option value="auto">运镜跟随</option>
    </select>
    <button v-else class="camera" @pointerdown.stop @click="changeCamera()">
      {{ wide ? "角色近景" : "场景全景" }}
    </button>
    <p v-if="error">{{ error }}</p>
  </div>
</template>
<style scoped>
.spatial {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    #29295e,
    #c186b0 34%,
    #ffbf8d 54%,
    #556699 70%,
    #17182e
  );
  cursor: grab;
}
.spatial-thought {
  position: absolute;
  left: 0;
  top: 0;
  visibility: hidden;
  pointer-events: none;
  z-index: 1;
  width: min(220px, 45%);
  will-change: transform;
}
.spatial-thought :deep(.cloud-anchor) {
  position: relative;
  left: auto;
  top: auto;
  width: 100%;
}
.flipped :deep(.cloud) {
  margin-left: auto;
}
.flipped :deep(.cloud::after) {
  left: auto;
  right: 8px;
  box-shadow: 12px 10px 0 -2px #fff4e9e0;
}
.camera {
  width: auto;
  position: absolute;
  right: 18px;
  bottom: 100px;
  color: #fff1db;
  background: #15162acc;
  padding: 10px 15px;
  border-radius: 20px;
  border: 1px solid #ffffff2b;
  cursor: pointer;
}
.spatial:active {
  cursor: grabbing;
}
.spatial p {
  position: absolute;
  top: 25%;
  text-align: center;
  width: 100%;
}
</style>
