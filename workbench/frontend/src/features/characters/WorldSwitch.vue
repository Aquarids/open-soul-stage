<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import WorldEnvironment from "./WorldEnvironment.vue";
import type { World } from "./environment";
import type { Fixture } from "../../../../../src/modules/world/object-motion.mjs";
const verbs: Record<string, string> = {
  approach: "走近",
  sit: "坐下",
  stand: "起身",
  pick_up: "拿起",
  drink: "喝一口",
  put_down: "放回",
  toggle: "开关",
};
function label(o: Fixture, a: string) {
  return a === "toggle" ? (o.on ? "关闭" : "打开") : verbs[a];
}
function goTo(key: string, name: string) {
  if (!props.disabled) return change("target=" + key);
  opened.value = null;
  emit("invite", "走到" + name);
}
function suggestObject(o: Fixture, a: string) {
  opened.value = null;
  emit("invite", o.name + " · " + label(o, a));
}
const props = defineProps<{
  fixtures?: Fixture[];
  environment?: World;
  owner: string;
  atHome?: boolean;
  residentName: string;
  disabled: boolean;
  inviteDisabled: boolean;
  spatial: boolean;
  form?: "2d" | "3d";
}>();
const emit = defineEmits<{
  market: [type: "skin" | "scene"];
  invite: [message: string];
  changed: [];
  environmentChanged: [];
  support: [hasSkin: boolean];
  failure: [message: string];
}>();
type Room = { id: string; name: string; room?: string };
type Dimension = {
  mode: string;
  skinId?: string;
  skinVersion?: string;
  skins: (Room & { version: string })[];
  form: string;
  two: boolean;
  three: boolean;
  other?: string;
  other3?: string;
  location?: string;
  locations: Room[];
};
const data = ref<Dimension>(),
  opened = ref<"scene" | "skin" | null>(null),
  busy = ref(false),
  error = ref("");
const url = "/api/profiles/" + props.owner + "/dimensions";

const canSwitch = computed(() =>
  props.spatial ? data.value?.two : data.value?.three || data.value?.two,
);
const rooms = computed(() => data.value?.locations ?? []);
async function request(path: string, body?: object) {
  const res = await fetch(
    path,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "操作失败");
  return result;
}
async function load() {
  try {
    data.value = await request(url);
    emit("support", !!data.value?.skins.length || !!data.value?.three);
  } catch {
    error.value = "暂时无法读取世界列表";
  }
}
onMounted(load);
const hint = ref("");
let timer = 0;
function explain(message: string) {
  hint.value = message;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => (hint.value = ""), 3800);
}
onBeforeUnmount(() => window.clearTimeout(timer));
async function change(query: string) {
  if (busy.value || props.disabled) return;
  if (query === "mode=2d" && props.atHome === false) {
    explain(props.residentName + "不在家中，无法切换到 2D 场景。");
    return;
  }
  hint.value = "";
  busy.value = true;
  error.value = "";
  try {
    if (
      (query.startsWith("mode=") && !canSwitch.value) ||
      (query === "form=3d" && !data.value?.three)
    ) {
      const other =
        query === "form=3d" ? data.value?.other3 : data.value?.other;
      if (!other) throw Error("请先安装对应角色包");
      await request("/api/workshop/assets", {
        id: other,
        attach: props.owner,
      });
      await load();
    }
    data.value = await request(url + "?" + query, {});
    opened.value = null;
    emit("changed");
  } catch (e) {
    opened.value = null;
    emit("failure", (e as Error).message);
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function useSkin(id: string) {
  if (props.disabled || busy.value) return;
  busy.value = true;
  try {
    await request("/api/workshop/assets", { id, attach: props.owner });
    await load();
    if (!props.spatial) {
      busy.value = false;
      await change("mode=3d");
      return;
    }
    opened.value = null;
    emit("changed");
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
defineExpose({
  refresh: load,
  show(which: "scene" | "skin") {
    opened.value = which;
    error.value = "";
    void load();
  },
  close() {
    opened.value = null;
  },
});
</script>
<template>
  <div class="picker" @keydown.esc="opened = null">
    <div class="segments" role="group" aria-label="切换场景维度">
      <span>{{ atHome === undefined ? "世界" : "场景" }}</span>
      <span v-if="hint" class="mode-hint" role="status">{{ hint }}</span>
      <button
        v-for="mode in ['2d', '3d'] as const"
        :key="mode"
        :aria-pressed="spatial === (mode === '3d')"
        :title="
          mode === '2d' && atHome !== undefined ? '仅在自己家中可用' : undefined
        "
        :disabled="
          disabled ||
          busy ||
          !data ||
          (mode === '2d' && !data.two && !data.other)
        "
        @click="spatial !== (mode === '3d') && change('mode=' + mode)"
      >
        {{ mode.toUpperCase() }}
      </button>
    </div>
    <div
      v-if="spatial"
      class="segments forms"
      role="group"
      aria-label="切换人物形象"
    >
      <span>人物</span>
      <button
        v-for="item in ['2d', '3d'] as const"
        :key="item"
        :aria-pressed="form === item"
        :title="item === '2d' ? 'Live2D' : '三维形象'"
        :disabled="
          disabled ||
          busy ||
          !data ||
          (item === '2d' ? !data.two : !data.three && !data.other3)
        "
        @click="form !== item && change('form=' + item)"
      >
        {{ item.toUpperCase() }}
      </button>
    </div>
    <section v-if="opened" class="world-panel">
      <div class="heading">
        <strong>{{
          opened === "scene" ? "场景与站位" : "切换皮肤"
        }}</strong><button @click="opened = null">收起</button>
      </div>
      <template v-if="opened === 'skin'">
        <button
          v-if="data?.two"
          :disabled="disabled || busy || !spatial || form === '2d'"
          @click="change('form=2d')"
        >
          原版 · Live2D
        </button>
        <button
          v-for="skin in data?.skins"
          :key="skin.id"
          :disabled="
            disabled ||
            busy ||
            (spatial &&
              form === '3d' &&
              data?.skinId === skin.id &&
              data?.skinVersion === skin.version)
          "
          @click="useSkin(skin.id)"
        >
          {{ skin.name }} · 3D
        </button>
        <p v-if="!spatial">选择 3D 皮肤将一并进入 3D 世界。</p>
        <button @click="emit('market', 'skin')">从市场导入皮肤</button>
      </template>
      <template v-else>
        <WorldEnvironment
          v-if="environment"
          :world="environment"
          @changed="emit('environmentChanged')"
        />
        <strong>3D 场景</strong>
        <button
          v-for="r in rooms"
          :key="r.id"
          :disabled="disabled || busy || data?.location === r.id"
          @click="change('room=' + encodeURIComponent(r.id))"
        >
          {{ r.name }}{{ data?.location === r.id ? " · 当前" : "" }}
        </button>
        <button @click="emit('market', 'scene')">从市场导入世界或场景</button>
        <template v-if="fixtures?.length">
          <strong>物件互动</strong>
          <p v-if="form === '2d'">切换到 3D 人物后，可以坐下和拿取物品。</p>
          <div class="positions" v-for="o in fixtures" :key="o.uid">
            <span
              >{{ o.style?.name ?? o.name
              }}<small
                >{{
                  o.occupied
                    ? " · 已落座"
                    : o.held
                      ? " · 手持"
                      : o.on != null
                        ? o.on
                          ? " · 开"
                          : " · 关"
                        : ""
                }}{{ o.amount != null ? " · " + o.amount + " ml" : "" }}</small
              ></span
            >
            <div class="positions">
              <button
                v-for="a in o.actions"
                :key="a"
                :disabled="inviteDisabled || busy"
                @click="suggestObject(o, a)"
              >
                {{ label(o, a) }}
              </button>
            </div>
          </div>
          <strong>站位</strong>
        </template>
        <div class="positions">
          <button
            v-for="(name, key) in {
              left: '左侧',
              center: '中央',
              right: '右侧',
              far:
                data?.locations.find((r) => r.id === data?.location)?.name ===
                '家'
                  ? '窗边'
                  : '远处',
              near: '近处',
            }"
            :key="key"
            :disabled="inviteDisabled || busy"
            @click="goTo(key, name)"
          >
            {{ name }}
          </button>
        </div>
        <p>拖动旋转视角，滚轮缩放。</p>
      </template>
      <p v-if="disabled">请先结束当前互动或等待角色空闲。</p>
      <p v-if="error" role="alert">{{ error }}</p>
    </section>
  </div>
</template>
<style scoped>
.picker {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-right: auto;
  font-size: 14px;
  white-space: nowrap;
}
.mode-hint {
  position: absolute;
  top: calc(100% + 7px);
  left: 0;
  padding: 9px 14px;
  background: #17162bef;
  color: var(--accent);
  border-radius: 14px;
  white-space: normal;
  width: max-content;
  max-width: min(300px, 70vw);
  line-height: 1.5;
  z-index: 6;
}
.segments {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  background: #161529de;
  color: #e2dbe9;
  border: 1px solid #ffffff26;
  border-radius: 24px;
  padding: 4px 5px 4px 13px;
  line-height: 1;
}
.segments span {
  margin-right: 5px;
}
button,
a {
  font: inherit;
  color: inherit;
  text-decoration: none;
  cursor: pointer;
  border: 0;
  line-height: 1.2;
  border-radius: 18px;
  background: #ffffff0c;
  padding: 10px;
}
.segments button {
  padding: 7px 10px;
  background: none;
  color: #e8e3ef;
  font-weight: 600;
}
button:not(:disabled):hover {
  background: #ffffff22;
}
.segments button[aria-pressed="true"] {
  color: #291b27;
  background: #ffd5a6;
}
button:disabled:not([aria-pressed="true"]) {
  opacity: 0.48;
  cursor: default;
}
.world-panel {
  position: absolute;
  right: 20px;
  top: 70px;
  display: grid;
  gap: 12px;
  background: #16162cfa;
  border: 1px solid #ffffff25;
  max-height: 64vh;
  overflow: auto;
  width: min(330px, 90vw);
  padding: 19px;
  border-radius: 22px;
  box-shadow: 0 22px 42px #09091756;
  white-space: normal;
}
.heading,
.positions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  flex-wrap: wrap;
}
.world-panel p {
  line-height: 1.6;
  margin: 0;
  color: #bcbad1;
}
.world-panel a {
  color: var(--accent);
  text-align: center;
}
@media (max-width: 1240px) {
  .picker {
    gap: 4px;
    font-size: 13px;
  }
  .mode-hint {
    position: absolute;
    top: calc(100% + 7px);
    left: 0;
    padding: 9px 14px;
    background: #17162bef;
    color: var(--accent);
    border-radius: 14px;
    white-space: normal;
    width: max-content;
    max-width: min(300px, 70vw);
    line-height: 1.5;
    z-index: 6;
  }
  .segments {
    position: relative;
    padding-left: 9px;
  }
  .segments button {
    padding: 7px;
  }
}
@media (max-width: 1010px) {
  .forms {
    position: absolute;
    left: 18px;
    top: 66px;
  }
  .world-panel {
    top: 108px;
  }
}
@media (max-width: 660px) {
  .picker {
    font-size: 12px;
  }
  .mode-hint {
    position: absolute;
    top: calc(100% + 7px);
    left: 0;
    padding: 9px 14px;
    background: #17162bef;
    color: var(--accent);
    border-radius: 14px;
    white-space: normal;
    width: max-content;
    max-width: min(300px, 70vw);
    line-height: 1.5;
    z-index: 6;
  }
  .segments {
    position: relative;
    padding: 3px 3px 3px 7px;
  }
  .segments button {
    padding: 6px;
  }
  .forms {
    left: 10px;
    top: 52px;
  }
}
</style>
