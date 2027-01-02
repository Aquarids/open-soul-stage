<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed } from "vue";
import Residents from "./Residents.vue";
import { sceneStage, followView } from "./sceneStage";
import { rainSound } from "./rain";
import { cameraDirector } from "./cameraDirector";

import * as T from "three";
import { flatFocus, type Model } from "./assembly";
import type { Town } from "./community";
import type { VideoFrameSink } from "./videoRecording";
const props = defineProps<{
  town: Town;
  quiet: boolean;
  room: string;
  code: string;
  focus: string;
  cinematic?: boolean;
  directing?: boolean;
  onAir?: string;
  district: string;
  speaker: string;
  lip: number;
  monitor?: HTMLCanvasElement;
  recordFrame?: VideoFrameSink;
  performers?: InstanceType<typeof Residents>;
}>();
const emit = defineEmits<{
  enter: [room: string];
  follow: [id: string];
  free: [];
  manual: [];
  district: [room: string];
  status: [msg: string];
  mix: [ctx: CanvasRenderingContext2D];
}>();
const audio = rainSound();
const outside = computed(() => props.code === "@town");
const visible = computed(() =>
  props.town.members.filter((m) =>
    outside.value
      ? !!m.trip || !!props.town.map.places[m.room]
      : !m.trip && m.room === props.room,
  ),
);
const actors = ref<InstanceType<typeof Residents>>();
const lastSpeech = computed(() =>
  [...props.town.events]
    .reverse()
    .find((e) => e.kind === "speech" && e.actor === props.focus),
);
let overview = () => {},
  locate: (id: string) => void = () => {};
let photo: ReturnType<typeof sceneStage>["photo"] | undefined;
defineExpose({
  photo: () => photo?.(),
  overview: () => overview(),
  locate: (id: string) => locate(id),
});
const host = ref<HTMLElement>(),
  error = ref("");
const stop = new AbortController();
let cleanup = () => {};
let { distance, theta, pitch } = followView;
function reset() {
  ({ distance, theta, pitch } = followView);
}
onBeforeUnmount(() => {
  stop.abort();
  cleanup();
});
onMounted(async () => {
  try {
    const signal = stop.signal;
    const model: Model = await (
      await fetch(
        "/api/community?scene=" +
          encodeURIComponent(outside.value ? props.code : props.room),
        {
          signal,
        },
      )
    ).json();
    if (signal.aborted || !host.value) return;
    const el = host.value;
    const stage = sceneStage(el, model, signal, audio);
    const {
      scene,
      camera,
      gl,
      resize,

      atmosphere,
      orbit,
    } = stage;
    const { draw, cast } = (props.performers ?? actors.value!).attach(
      stage,
      signal,
    );
    let anchor = new T.Vector3(),
      first = true,
      frame = 0,
      prev = 0;
    const canvas = gl.domElement;
    const director = cameraDirector();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const keys = new Set<string>();
    const key = (e: KeyboardEvent) => {
      if (e.type === "keyup") keys.delete(e.code);
      else if (
        !/INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement)?.tagName) &&
        !e.ctrlKey &&
        !e.metaKey &&
        ["KeyW", "KeyS", "KeyA", "KeyD"].includes(e.code)
      ) {
        keys.add(e.code);
        if (props.focus) emit("free");
      }
    };
    const clear = () => keys.clear();
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", clear);
    const overviewDistance = () => {
      const [l, b, r, f] = props.town.map.bounds;
      return Math.max(
        22,
        (r - l + 10) / Math.max(0.4, camera.aspect) / 0.64,
        (f - b + 5) / 0.634,
      );
    };
    const center = model.positions?.center ?? [0, 0, 0];
    const points = Object.values(model.positions ?? {});
    const roomBounds = [
      Math.min(center[0] - 2, ...points.map((p) => p[0])),
      Math.min(center[2] - 2, ...points.map((p) => p[2])),
      Math.max(center[0] + 2, ...points.map((p) => p[0])),
      Math.max(center[2] + 2, ...points.map((p) => p[2])),
    ];
    overview = () => {
      if (!outside.value) {
        reset();
        anchor.set(center[0], center[1] + 1.06, center[2]);
        first = false;
        return;
      }
      const [l, b, r, f] = props.town.map.bounds;
      anchor.set((l + r) / 2, 1.6, (b + f) / 2);
      theta = 0.08;
      pitch = 0.94;
      distance = overviewDistance();
      first = false;
    };
    locate = (id) => {
      const lot = props.town.map.places[id];
      if (lot) {
        const [height, zoom, elev, angle] = lot.view ?? [1.68, 14, 0.36, 0.12];
        anchor.set(lot.x, height, lot.z);
        theta = angle;
        pitch = elev;
        distance = zoom;
        first = false;
      }
    };
    let drag: number[] | null = null,
      prevFocus = "",
      framed = false;
    canvas.style.touchAction = "none";
    canvas.oncontextmenu = (e) => e.preventDefault();
    canvas.onpointerdown = (e) => {
      canvas.setPointerCapture(e.pointerId);
      drag = [theta, pitch, e.clientX, e.clientY, anchor.x, anchor.z, e.button];
    };
    canvas.onpointermove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag[2],
        dy = e.clientY - drag[3];
      if ((props.cinematic || props.directing) && Math.hypot(dx, dy) > 5)
        emit("manual");
      if (
        drag[6] === 2 ||
        props.focus ||
        (!outside.value && !props.monitor) ||
        e.shiftKey
      ) {
        theta = drag[0] - dx * 0.006;
        pitch = T.MathUtils.clamp(drag[1] + dy * 0.005, 0.08, 1.48);
      } else {
        const k = (distance * 0.72) / Math.max(1, el.clientHeight);
        anchor.x = drag[4] - k * (dx * Math.cos(theta) + dy * Math.sin(theta));
        anchor.z = drag[5] - k * (-dx * Math.sin(theta) + dy * Math.cos(theta));
      }
    };
    canvas.onpointerup = (e) => {
      if (
        !drag ||
        drag[6] ||
        Math.hypot(e.clientX - drag[2], e.clientY - drag[3]) > 5
      )
        return;
      const rect = canvas.getBoundingClientRect(),
        ray = new T.Raycaster();
      ray.setFromCamera(
        new T.Vector2(
          (2 * (e.clientX - rect.left)) / rect.width - 1,
          1 - (2 * (e.clientY - rect.top)) / rect.height,
        ),
        camera,
      );
      const hits = ray.intersectObjects(scene.children, true);
      for (const hit of hits) {
        let obj: T.Object3D | null = hit.object,
          room = "",
          who = "",
          shown = true;
        while (obj) {
          shown = shown && obj.visible;
          room = room || obj.userData.room;
          who = who || obj.userData.actor;
          obj = obj.parent;
        }
        if (!shown) continue;
        if (who) {
          emit("follow", who);
          break;
        }
        if (room) {
          if (props.town.rooms.some((r) => r.id === room && r.indoor))
            emit("enter", room);
          else {
            emit("district", room);
          }
          break;
        }
      }
    };
    canvas.onlostpointercapture = () => (drag = null);
    canvas.onwheel = (e) => {
      e.preventDefault();
      if (props.cinematic || props.directing) emit("manual");
      distance = T.MathUtils.clamp(
        distance * Math.exp(e.deltaY * 0.001),
        3,
        outside.value ? overviewDistance() * 1.3 : 13,
      );
    };
    function render(now: number) {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      const t = props.town,
        ms = t.now + Math.max(0, now - t.received) * (t.time.rate ?? 1),
        residents = visible.value;
      const focus = residents.find((m) => m.id === props.focus);
      if (!framed && el.clientHeight && el.clientWidth) {
        camera.aspect = el.clientWidth / el.clientHeight;
        if ((outside.value || props.monitor) && !focus) {
          if (outside.value && props.district) locate(props.district);
          else overview();
        }
        framed = true;
      }
      const program = props.cinematic && focus && t.cameraProgram;
      if (focus && prevFocus !== props.focus && !program) {
        reset();
        first = true;
      }
      prevFocus = props.focus;
      if (!focus && (outside.value || props.monitor)) {
        const dx = Number(keys.has("KeyD")) - Number(keys.has("KeyA")),
          dz = Number(keys.has("KeyS")) - Number(keys.has("KeyW")),
          k = dt * Math.max(5, distance * 0.45);
        const [l, b, r, f] = outside.value ? t.map.bounds : roomBounds;
        anchor.x = T.MathUtils.clamp(
          anchor.x + k * (dx * Math.cos(theta) + dz * Math.sin(theta)),
          l,
          r,
        );
        anchor.z = T.MathUtils.clamp(
          anchor.z + k * (-dx * Math.sin(theta) + dz * Math.cos(theta)),
          b,
          f,
        );
      }
      draw(now, dt, ms);
      const actor = focus && cast.get(focus.id);
      const bed = focus?.asleep ? stage.bed?.center : undefined;
      const liveSide =
        props.directing && props.onAir === focus?.id && focus
          ? t.members.indexOf(focus) % 2 === 0
            ? -1
            : 1
          : 0;
      if (!program) director.reset();
      if (program && actor && focus) {
        const lens = {
          distance: bed ? distance * 0.57 : distance,
          theta,
          pitch,
        };
        const recent = lastSpeech.value;
        director.update(
          program,
          {
            id: focus.id,
            position: actor.body.position,
            yaw: actor.frame?.yaw ?? 0,
            seated: actor.frame?.sit ?? 0,
            moving: !!actor.frame?.moving,
            flat: !!actor.flat,
            bed,
            liveSide,
            speaking:
              props.speaker === focus.id ||
              (!!recent && ms - recent.at < 4400 * (t.time.rate ?? 1)),
            active:
              !!focus.life?.activity?.started ||
              !!actor.frame?.reach ||
              !!actor.frame?.drink,
          },
          cast,
          anchor,
          lens,
          dt,
          camera.aspect,
          reduced,
          first,
        );
        ({ distance, theta, pitch } = lens);
        if (bed) distance /= 0.57;
        first = false;
      } else if (bed) {
        anchor.copy(bed);
        first = false;
      } else if (actor) {
        const aim = actor.body.position
          .clone()
          .setY(actor.flat ? flatFocus : 1.02);
        if (props.directing) {
          const close = liveSide !== 0;
          distance = close ? 4.65 : followView.distance;
          theta = close ? liveSide * 0.23 : followView.theta;
          pitch = close ? 0.16 : followView.pitch;
          if (close) aim.y += 0.14;
        }
        anchor.lerp(aim, first ? 1 : 1 - Math.exp(-6 * dt));
        first = false;
      }
      stage.updateFixtures(
        (district) => t.roomValues[district ?? props.room],
        (id) => cast.get(id),
      );
      if (bed) orbit(anchor, distance * 0.57, theta, Math.max(0.37, pitch));
      else orbit(anchor, distance, theta, pitch);
      atmosphere(
        t,
        anchor,
        dt,
        ms,
        !!t.lightsOff[props.room] ||
          !!(stage.bed && residents.some((m) => m.asleep)),
        props.quiet,
        t.narrative.active,
        outside.value ? t.crowd : undefined,
      );
      if (props.monitor && props.focus && !actor?.body.visible) {
        frame = requestAnimationFrame(render);
        return;
      }
      const ctx = stage.renderOutput(
        props.monitor,
        focus && !actor?.body.visible ? undefined : props.recordFrame,
      );
      if (ctx) emit("mix", ctx);
      photo = stage.photo;
      frame = requestAnimationFrame(render);
    }
    cleanup = () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", clear);
      cancelAnimationFrame(frame);
      resize.disconnect();
      scene.traverse((o) => {
        if (
          o instanceof T.Mesh ||
          o instanceof T.Points ||
          o instanceof T.Sprite
        ) {
          o.geometry.dispose();
          o.material.dispose();
          if (o instanceof T.InstancedMesh) o.dispose();
        }
      });

      gl.dispose();
      canvas.remove();
    };
    frame = requestAnimationFrame(render);
  } catch {
    if (!stop.signal.aborted)
      error.value = "场景加载失败，请检查场景包和 WebGL";
  }
});
</script>
<template>
  <div ref="host" class="panorama">
    <Residents
      v-if="!performers"
      ref="actors"
      :members="visible"
      :wind="(town.nature?.wind ?? 1) * (outside ? 1 : 0.24)"
      :contacts="town.contacts"
      :places="outside ? town.map.places : undefined"
      :speaker="speaker"
      :lip="lip"
      :focus="focus"
      @status="emit('status', $event)"
    />
    <span v-if="error">{{ error }}</span>
  </div>
</template>
<style scoped>
.panorama {
  position: absolute;
  inset: 0;
  background: linear-gradient(#344278, #b581a5 42%, #efb082 62%, #46537a);
}
button,
span {
  position: absolute;
  bottom: 16px;
  right: 16px;
  color: #fff3d9;
  border: 1px solid #fff2;
  background: #11152adb;
  padding: 9px 14px;
  border-radius: 24px;
}
span {
  left: 12px;
  right: auto;
}
</style>
