<script setup lang="ts">
import { ref, watch, onBeforeUnmount, nextTick } from "vue";
import type { CameraFrame } from "./photo";
import type { Stage } from "./environment";
import type { World } from "./environment";
const props = defineProps<{ stage?: Stage; url: string; world?: World }>();
const emit = defineEmits<{ error: [message: string] }>();
const root = ref<HTMLElement>(),
  held = ref<HTMLImageElement>(),
  lift = ref<HTMLImageElement>(),
  close = ref<HTMLImageElement>();
const art = (id: string) => props.url + "/art/" + id;
let disposed = false;
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
const duration = (ms: number) => (reduce.matches ? 1 : ms);
const visible = ref(false);
let sequence = 0;
const playback = new Set<Animation>();
function reset() {
  sequence++;
  visible.value = false;
  for (const motion of playback) motion.cancel();
  playback.clear();
}
watch(() => [props.stage?.held?.id, props.stage?.away].join(":"), reset);
async function present(action: string) {
  const [, op, id, middle] = action.split(":");
  reset();
  const ticket = sequence;
  await nextTick();
  if (op !== "carry" && op !== "offer") {
    await new Promise((resolve) => setTimeout(resolve, duration(680)));
    return ticket === sequence && !disposed;
  }
  const plate = held.value,
    near = close.value,
    pick = lift.value;
  if (!plate || !near || !pick || !id || !props.stage?.held) return false;
  const portion = op === "offer" && middle !== props.stage.held.id;
  if (op === "carry" && props.stage.held.id !== id) return false;
  if (op === "offer" && !middle) return false;
  const jobs = [plate.decode()];
  if (op === "offer") {
    near.src = art(id);
    jobs.push(near.decode());
    if (portion) {
      pick.src = art(middle);
      jobs.push(pick.decode());
    }
  }
  let timer = 0;
  try {
    await Promise.race([
      Promise.all(jobs),
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(Error("timeout")), 6500);
      }),
    ]);
    if (ticket !== sequence || disposed) return false;
    visible.value = true;
    const ms = reduce.matches
      ? 1400
      : op === "carry"
        ? 2400
        : portion
          ? 4600
          : 3200;
    const animate = (el: HTMLElement, keys: Keyframe[]) => {
      const motion = el.animate(keys, { duration: ms, easing: "ease-in-out" });
      playback.add(motion);
      return motion.finished;
    };
    const clips: Promise<Animation>[] = [];
    if (op === "carry")
      clips.push(
        animate(plate, [
          { opacity: 0 },
          { opacity: 1, offset: 0.13 },
          { opacity: 1, offset: 0.9 },
          { opacity: 0 },
        ]),
      );
    else {
      clips.push(
        animate(plate, [
          { opacity: 0 },
          { opacity: 1, offset: 0.08 },
          { opacity: 0, offset: portion ? 0.21 : 0.32 },
          { opacity: 0, offset: 0.82 },
          { opacity: 1, offset: 0.93 },
          { opacity: 0 },
        ]),
      );
      if (portion)
        clips.push(
          animate(pick, [
            { opacity: 0 },
            { opacity: 0, offset: 0.08 },
            { opacity: 1, offset: 0.21 },
            { opacity: 1, offset: 0.31 },
            { opacity: 0, offset: 0.44 },
            { opacity: 0, offset: 0.76 },
            { opacity: 1, offset: 0.84 },
            { opacity: 0, offset: 0.93 },
            { opacity: 0 },
          ]),
        );
      const zoom = reduce.matches ? 1 : 1.06;
      clips.push(
        animate(near, [
          { opacity: 0 },
          { opacity: 0, offset: portion ? 0.31 : 0.15, transform: "scale(1)" },
          { opacity: 1, offset: portion ? 0.44 : 0.32, transform: "scale(1)" },
          { opacity: 1, offset: 0.74, transform: "scale(" + zoom + ")" },
          { opacity: 0, offset: portion ? 0.84 : 0.93 },
          { opacity: 0 },
        ]),
      );
    }
    clearTimeout(timer);
    await Promise.race([
      Promise.all(clips),
      new Promise((_, reject) => {
        timer = window.setTimeout(
          () => reject(Error("animation timeout")),
          ms + 800,
        );
      }),
    ]);
    return ticket === sequence && !disposed;
  } catch {
    if (ticket === sequence && !disposed)
      emit("error", "展示暂时不可用，已回到当前角色。");
    return false;
  } finally {
    clearTimeout(timer);
    if (sequence === ticket) reset();
  }
}
onBeforeUnmount(() => {
  disposed = true;
  reset();
});
function paint(
  ctx: CanvasRenderingContext2D,
  area: DOMRect,
  frame: CameraFrame,
) {
  const presence = root.value,
    actor = presence?.parentElement;
  if (!presence || !actor) return;
  const style = getComputedStyle(actor);
  const opacity =
    Number(style.opacity) * Number(getComputedStyle(presence).opacity);
  if (style.visibility === "hidden" || !opacity || !actor.offsetHeight) return;
  function draw(
    el: HTMLCanvasElement | HTMLImageElement,
    alpha: number,
    bottom = false,
  ) {
    const box = el.getBoundingClientRect();
    const w = el instanceof HTMLImageElement ? el.naturalWidth : el.width;
    const h = el instanceof HTMLImageElement ? el.naturalHeight : el.height;
    if (!w || !h || !box.width || !box.height || !alpha) return;
    const k = Math.min(box.width / w, box.height / h);
    ctx.globalAlpha = opacity * alpha;
    ctx.drawImage(
      el,
      box.left - area.left + (box.width - w * k) / 2,
      box.top - area.top + (box.height - h * k) * (bottom ? 1 : 0.5),
      w * k,
      h * k,
    );
  }
  ctx.save();
  const box = actor.getBoundingClientRect();
  const shadow = getComputedStyle(actor, "::before");
  const scale = box.height / actor.offsetHeight;
  const offset = parseFloat(shadow.bottom) * scale || 0;
  ctx.save();
  ctx.translate(
    box.left - area.left + box.width * 0.5,
    box.bottom - area.top - offset - box.height * 0.02,
  );
  ctx.scale(box.width * 0.13, box.height * 0.02);
  const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  shade.addColorStop(0, "#0a091d66");
  shade.addColorStop(1, "#0a091d00");
  ctx.fillStyle = shade;
  ctx.globalAlpha = opacity;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
  const bodyOpacity = Number(
    getComputedStyle(presence.firstElementChild!).opacity,
  );
  if (bodyOpacity) {
    const surface = frame();
    if (!surface) throw Error("avatar unavailable");
    draw(surface, bodyOpacity);
  }
  for (const img of [held.value, lift.value, close.value])
    if (img?.complete && img.naturalWidth)
      draw(img, Number(getComputedStyle(img).opacity), true);
  ctx.restore();
}
defineExpose({ present, paint });
</script>
<template>
  <div
    ref="root"
    class="presence"
    :class="{ away: stage?.away, carrying: visible }"
  >
    <div class="body"><slot /></div>
    <img
      v-if="stage?.held"
      :src="art(stage.held.id)"
      ref="held"
      class="held"
      :alt="stage.held.name"
    />
    <img ref="lift" class="offering" alt="" />
    <img ref="close" class="offering" alt="" />
  </div>
</template>
<style scoped>
.presence,
.body,
.held,
.offering {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  object-fit: contain;
  object-position: 50% 100%;
}
.presence {
  transition:
    opacity 0.42s ease 0.08s,
    transform 0.62s ease;
  transform-origin: 50% 100%;
}
.presence.away {
  opacity: 0;
  transform: translateX(28%) scale(0.9);
}
.body {
  opacity: 1;
  transition: opacity 0.09s;
  pointer-events: auto;
}
.offering,
.held {
  opacity: 0;
}
.held {
  transition: opacity 0.19s;
}
.carrying .body {
  opacity: 0;
}
.offering {
  transform-origin: 50% 65%;
}
@media (prefers-reduced-motion: reduce) {
  .presence,
  .body,
  .held {
    transition: none;
  }
}
</style>
