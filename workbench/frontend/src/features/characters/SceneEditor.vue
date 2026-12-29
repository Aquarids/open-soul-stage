<script setup lang="ts">
import { ref, computed, watch } from "vue";
import {
  gridLines,
  farEdge,
} from "../../../../../src/modules/world/ground.mjs";
import { X, Plus, Trash2, Lightbulb, Layers, RotateCcw } from "lucide-vue-next";
import { backgroundUrl, type World, type Prop } from "./environment";
import { sourceUrl } from "./scene-layers";
import { onRoad, routeAt } from "../../../../../src/modules/world/route.mjs";
const props = defineProps<{
  world: World;
  url: string;
  save: (cmd: Record<string, unknown>) => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const grid = ref(true);
const orientation = ref("");
const surface = ref<HTMLElement>(),
  selected = ref(""),
  asset = ref(0),
  busy = ref(false),
  preview = ref<{ uid: string; x: number; y: number }>(),
  ratio = ref(1.5);
const objects = computed(() => props.world.place.objects ?? []),
  item = computed(() => objects.value.find((o) => o.uid === selected.value));
watch(
  () => props.world.place.library,
  (items) => {
    if (items?.length && !items.some((o) => o.index === asset.value))
      asset.value = items[0].index;
  },
  { immediate: true },
);
const offset = computed(
  () => routeAt(props.world.route, props.world.clock.now).offset,
);
watch(
  objects,
  (list) => {
    if (!list.some((x) => x.uid === selected.value))
      selected.value = list[0]?.uid ?? "";
  },
  { immediate: true },
);
const widths = ref<Record<string, number>>({});
const path = (o: Prop) => sourceUrl(props.url, props.world.location, o);
function size(o: Prop, e: Event) {
  const img = e.target as HTMLImageElement;
  widths.value[path(o)] = img.naturalWidth / img.naturalHeight;
}
function style(o: Prop) {
  const [l, t, r, b] = o.src,
    drag = preview.value?.uid === o.uid ? preview.value : null;
  const w =
    (((o.height * (r - l)) / (b - t)) *
      (widths.value[path(o)] ?? ratio.value)) /
    ratio.value;
  return {
    width: w * 100 + "%",
    height: o.height * 100 + "%",
    left: ((drag?.x ?? onRoad(o.x, o.rate, offset.value)) - w / 2) * 100 + "%",
    top:
      (o.support === "ceiling" ? 0 : ((drag?.y ?? o.y) - o.height) * 100) + "%",
    zIndex: o.uid === selected.value ? 3 : o.depth === "front" ? 2 : 1,
  };
}
async function edit(op: string, extra: Record<string, unknown> = {}) {
  if (busy.value) return;
  if (
    op === "engineer" &&
    !confirm(
      "天理会读取当前场景和物件、执行隔离回放。最多 3 次代码生成与 4 次视觉检视，可能产生费用。验证通过后会自动保存进化存档。",
    )
  )
    return;
  if (
    op === "check" &&
    !confirm("使用视觉模型检视并修正选中物件？最多两次检视，可能产生费用。")
  )
    return;
  busy.value = true;
  const count = objects.value.length;
  try {
    await props.save({ op, uid: selected.value, ...extra });
    if (op === "add" && objects.value.length > count)
      selected.value = objects.value.at(-1)!.uid;
  } finally {
    busy.value = false;
    preview.value = undefined;
  }
}
let start:
  { x: number; y: number; dx: number; dy: number; uid: string } | undefined;
function begin(o: Prop, e: PointerEvent) {
  if (busy.value || !surface.value) return;
  selected.value = o.uid;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  start = {
    x: e.clientX,
    y: e.clientY,
    dx: onRoad(o.x, o.rate, offset.value),
    dy: o.y,
    uid: o.uid,
  };
}
function move(e: PointerEvent) {
  if (!start || !surface.value) return;
  const r = surface.value.getBoundingClientRect();
  preview.value = {
    uid: start.uid,
    x: Math.max(
      0.01,
      Math.min(0.99, start.dx + (e.clientX - start.x) / r.width),
    ),
    y: Math.max(
      props.world.place.ground && item.value?.support === "floor"
        ? farEdge(props.world.place.ground, start.dx) + item.value.height * 0.2
        : 0.05,
      Math.min(1, start.dy + (e.clientY - start.y) / r.height),
    ),
  };
}
function end() {
  const p = preview.value;
  start = undefined;
  if (item.value && p && p.uid === item.value.uid)
    void edit("move", { x: p.x, y: p.y });
}
</script>
<template>
  <section
    class="editor"
    role="dialog"
    aria-label="布置场景"
    @keydown.esc="emit('close')"
  >
    <header>
      <strong
        >布置{{ world.location === "home" ? "客厅" : world.place.name }}</strong
      ><button aria-label="关闭布置" @click="emit('close')"><X /></button>
    </header>
    <div class="surface" ref="surface" :style="{ aspectRatio: String(ratio) }">
      <img
        class="base"
        :src="backgroundUrl(url, world)"
        alt=""
        @load="
          ratio =
            ($event.target as HTMLImageElement).naturalWidth /
            ($event.target as HTMLImageElement).naturalHeight
        "
      />
      <svg
        v-if="grid && world.place.ground"
        class="floor-grid"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <polyline
          v-if="world.place.spatial"
          :points="world.place.spatial.path.map((p) => p.join(',')).join(' ')"
          style="stroke: #ffa1d8; stroke-width: 3px"
          vector-effect="non-scaling-stroke"
        />
        <polyline
          v-for="(line, i) in gridLines(world.place.ground)"
          :key="i"
          :points="line.map((p) => p.join(',')).join(' ')"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <button
        v-for="o in objects"
        :key="o.uid"
        :style="style(o)"
        :aria-label="o.name"
        :class="{ selected: o.uid === selected }"
        @pointerdown="begin(o, $event)"
        @pointermove="move"
        @pointerup="end"
        @pointercancel="
          start = undefined;
          preview = undefined;
        "
        @click="selected = o.uid"
      >
        <img
          :src="path(o)"
          draggable="false"
          @load="size(o, $event)"
          alt=""
          :style="{
            width: 100 / (o.src[2] - o.src[0]) + '%',
            height: 100 / (o.src[3] - o.src[1]) + '%',
            left: (-100 * o.src[0]) / (o.src[2] - o.src[0]) + '%',
            top: (-100 * o.src[1]) / (o.src[3] - o.src[1]) + '%',
            filter: o.on ? '' : 'brightness(.45)',
          }"
        />
      </button>
    </div>
    <label><input type="checkbox" v-model="grid" /> 地面网格</label>
    <label v-if="world.place.spatial"
      >角色身高（所有场景）
      <input
        style="width: 5em"
        type="number"
        min="60"
        max="270"
        step="1"
        :disabled="busy"
        :value="Math.round(world.place.spatial.actorM * 100)"
        @change="
          edit('body-height', {
            heightM: Number(($event.target as HTMLInputElement).value) / 100,
          })
        "
      />
      厘米
    </label>
    <small>落地物件自动贴地，吊挂物件沿顶部移动。松手保存。</small>
    <fieldset :disabled="busy">
      <div v-if="item">
        <select v-model="selected" aria-label="选中物件">
          <option v-for="(o, i) in objects" :key="o.uid" :value="o.uid">
            {{ i + 1 }} · {{ o.name
            }}{{ o.orientation ? " · " + o.orientation : "" }}
          </option>
        </select>
        <small v-if="world.extensions?.conditions[item.uid] != null"
          >完好度 {{ world.extensions.conditions[item.uid].toFixed(2) }}%</small
        >
        <label
          >大小{{
            item.mounted
              ? " · 约 " + Math.round(item.mounted.heightM * 100) + " 厘米"
              : item.metric
                ? " · " + Math.round(item.metric.heightM * 100) + " 厘米"
                : ""
          }}
          <input
            aria-label="物件大小"
            type="range"
            min=".05"
            max=".9"
            step=".01"
            :value="item.height"
            @change="
              edit('size', {
                height: Number(($event.target as HTMLInputElement).value),
              })
            "
        /></label>
        <button
          v-if="!item.asset && !item.furnitureId"
          title="调用视觉模型检查支撑和边缘，最多两次检视"
          @click="edit('check')"
        >
          检视并修正
        </button>
        <button
          v-if="world.canDiagnose && !item.asset && !item.furnitureId"
          @click="edit('engineer')"
        >
          {{ busy ? "检修中…" : "天理诊断" }}
        </button>
        <input
          v-model="orientation"
          aria-label="物件朝向"
          placeholder="希望朝向哪里？"
          maxlength="90"
        />
        <button
          :disabled="busy || !orientation.trim()"
          @click="edit('turn', { orientation: orientation.trim() })"
        >
          重绘朝向并检视
        </button>
        <button v-if="item.motion === 'glow'" @click="edit('toggle')">
          <Lightbulb />{{ item.on ? "关灯" : "开灯" }}
        </button>
        <button
          @click="
            edit('depth', { depth: item.depth === 'front' ? 'back' : 'front' })
          "
        >
          <Layers />{{ item.depth === "front" ? "移到人后" : "移到人前" }}
        </button>
        <button
          v-if="item.layerOverride"
          @click="edit('depth', { depth: 'auto' })"
        >
          自动遮挡
        </button>
        <button @click="edit('remove')"><Trash2 />移除</button>
      </div>
      <div>
        <select v-model="asset" aria-label="可添加物件">
          <option
            v-for="o in world.place.library"
            :value="o.index"
            :key="o.index"
          >
            {{ o.name }}{{ o.orientation ? " · " + o.orientation : "" }}
          </option>
        </select>
        <button @click="edit('add', { index: asset })"><Plus />添加</button>
        <button @click="edit('reset')"><RotateCcw />恢复布置</button>
      </div>
    </fieldset>
  </section>
</template>
<style scoped>
.editor {
  position: absolute;
  z-index: 9;
  inset: 3% 4%;
  background: #16172cf7;
  color: #fff3dd;
  border: 1px solid #ffffff28;
  border-radius: 22px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 16px;
  overflow: auto;
  box-shadow: 0 24px 90px #0007;
}
header,
fieldset div,
button,
label {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
header {
  justify-content: space-between;
  width: 100%;
  font: 22px var(--serif);
}
.surface {
  position: relative;
  overflow: hidden;
  width: min(100%, 83vh);
  flex: none;
  border-radius: 12px;
}
.floor-grid {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: #95e6ff85;
  stroke-width: 1px;
  pointer-events: none;
}
.surface .base {
  width: 100%;
  height: 100%;
  display: block;
}
.surface button {
  position: absolute;
  cursor: grab;
  touch-action: none;
  overflow: hidden;
  padding: 0;
  outline: 1px dashed #fff5;
  border: 0;
  background: none;
  border-radius: 0;
}
.surface button.selected {
  outline: 2px solid var(--accent);
  cursor: move;
}
.surface button img {
  position: absolute;
  pointer-events: none;
  max-width: none;
}
small {
  color: var(--muted);
}
fieldset {
  padding: 0;
  border: 0;
  display: grid;
  gap: 10px;
  font-size: 14px;
}
fieldset button,
header button {
  padding: 8px 12px;
  border-radius: 12px;
  color: var(--accent);
  background: #fff1;
  border: none;
}
select {
  min-width: 110px;
  width: auto;
  padding: 8px 28px 8px 12px;
}
input {
  width: 100px;
  accent-color: var(--accent);
}
svg {
  width: 17px;
  height: 17px;
}
</style>
