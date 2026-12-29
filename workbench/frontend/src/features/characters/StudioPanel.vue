<script setup lang="ts">
import { outfitPath } from "../avatar/api";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { X, Shirt, Smile, Footprints, RefreshCw, Play } from "lucide-vue-next";
import { presets } from "../../../../../src/modules/avatar/motion/presets.mjs";
const props = defineProps<{ id: string; open: boolean; busy: boolean }>();
const emit = defineEmits<{
  market: [];
  status: [content: string];
  close: [];
  arrival: [id: string];
  wear: [url: string];
  suggest: [request: string];
  working: [active: boolean];
}>();
type Kind = "outfit" | "expression" | "action";
type Item = {
  id: string;
  kind: Kind;
  name: string;
  phase: string;
  status: string;
  review: string;
  hasDraft?: boolean;
  attempts?: { phase: string; detail: string; created: number }[];
  entry?: string;
};
type Closet = {
  bases: { id: string; name: string }[];
  starter?: { id: string; name: string } | false;
  defaults: Record<string, string>;
  categories: Record<string, string>;
  items: { id: string; slot: string; name: string }[];
  wearing: Record<string, string>;
};
const wearing = ref(""),
  closet = ref<Closet>(),
  mixing = ref(false),
  chosen = ref<Record<string, string>>({});
const initial = computed(() =>
  closet.value?.starter ? closet.value.defaults : closet.value?.wearing,
);
const changes = computed(() =>
  Object.fromEntries(
    Object.entries(chosen.value)
      .filter(([slot, id]) => id !== (initial.value?.[slot] ?? ""))
      .map(([slot, id]) => [slot, id || null]),
  ),
);
const picks = (slot: string) =>
  closet.value?.items.filter((i) => i.slot === slot) ?? [];
function resetMix() {
  chosen.value = { ...initial.value };
}
async function combine() {
  if (saving.value || props.busy || !Object.keys(changes.value).length) return;
  saving.value = true;
  try {
    const r = await fetch(base, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pieces: changes.value,
        startFrom: closet.value?.starter ? closet.value.starter.id : undefined,
      }),
    });
    if (!r.ok) throw Error();
    const look = await r.json();
    await refresh();
    resetMix();
    suggest("换上「" + look.name + "」");
  } catch {
    emit("status", "暂时无法试穿这些单品，已保留原来的穿着。");
  } finally {
    saving.value = false;
  }
}
const tabs = [
  { id: "outfit", title: "衣橱", icon: Shirt },
  { id: "expression", title: "表情", icon: Smile },
  { id: "action", title: "动作", icon: Footprints },
] as const;
const base = "/api/profiles/" + props.id + "/studio";
const tab = ref<Kind>("outfit"),
  items = ref<Item[]>([]),
  selected = ref(""),
  message = ref(""),
  saving = ref(false);
const visible = computed(() =>
  items.value.filter((row) => row.kind === tab.value),
);
const defaults = computed(() =>
  [
    ...presets.map(({ kind, id, label, clip }) => ({ kind, id, label, clip })),
    ...[
      ["expression", "smile", "微笑"],
      ["expression", "wink", "眨单眼"],
      ["action", "cute", "卖萌"],
      ["action", "hush", "嘘"],
      ["action", "walk", "走路"],
      ["action", "jump", "跳跃"],
      ["action", "dance", "跳舞"],
    ].map(([kind, id, label]) => ({ kind, id, label, clip: undefined })),
  ].filter((p) => p.kind === tab.value),
);
function suggest(action: string) {
  if (props.busy) return;
  emit("suggest", action);
  emit("close");
}
const working = (item: Item) => ["queued", "working"].includes(item.status);
let poll: number | undefined,
  n = 0,
  disposed = false;
async function refresh() {
  const key = ++n;
  clearTimeout(poll);
  try {
    const res = await fetch(base);
    if (!res.ok) throw Error();
    const data = await res.json();
    if (disposed || key !== n) return;
    for (const item of data.items as Item[]) {
      const previous = items.value.find((row) => row.id === item.id);
      if (
        (working(item) ||
          (previous && working(previous)) ||
          (!previous && data.arrival === item.id)) &&
        previous?.phase !== item.phase
      )
        emit("status", "「" + item.name + "」" + item.phase);
    }
    const was = selected.value;
    const first =
      !closet.value || !!closet.value.starter !== !!data.wardrobe?.starter;
    closet.value = data.wardrobe;
    wearing.value = data.wearing;
    if (first || was !== (data.selected?.id ?? "")) resetMix();
    items.value = data.items;
    message.value = "";
    selected.value = data.selected?.id ?? "";
    emit("wear", outfitPath(props.id, data.selected));
    const active = items.value.some(working);
    emit("working", active);
    if (data.arrival) emit("arrival", data.arrival);
    if (active || data.arrival) poll = window.setTimeout(refresh, 2500);
    else if (data.retryAfter)
      poll = window.setTimeout(refresh, data.retryAfter);
  } catch {
    if (!disposed && key === n) {
      message.value = "暂时无法读取作品。";
      if (items.value.some(working)) poll = window.setTimeout(refresh, 6000);
    }
  }
}
async function choose(id: string, action: "retry" | "repair") {
  if (saving.value) return;
  saving.value = true;
  message.value = "";
  try {
    const r = await fetch(base + "/" + id + "/" + action, {
      method: "POST",
    });
    if (!r.ok) throw Error();
    await refresh();
  } catch {
    message.value = "操作没有完成，请刷新重试。";
  } finally {
    saving.value = false;
  }
}
watch(message, (v) => {
  if (v) emit("status", v);
});
onMounted(refresh);
watch(
  () => props.open,
  (open) => {
    if (open) {
      resetMix();
      void refresh();
    }
  },
);
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(poll);
});
defineExpose({ refresh });
</script>
<template>
  <section v-if="open" class="studio-drawer" aria-label="衣橱与演出">
    <header>
      <strong>衣橱与演出</strong
      ><button aria-label="收起衣橱" @click="emit('close')"><X /></button>
    </header>
    <nav>
      <button
        v-for="t in tabs"
        :key="t.id"
        :aria-pressed="t.id === tab"
        @click="tab = t.id"
      >
        <component :is="t.icon" />{{ t.title
        }}<i v-if="items.some((i) => i.kind === t.id && working(i))" />
      </button>
    </nav>
    <button v-if="tab === 'outfit'" @click="emit('market')">
      从市场导入服装或配饰
    </button>

    <div v-if="tab === 'outfit' && closet?.items.length" class="switch">
      <button :aria-pressed="!mixing" @click="mixing = false">整套穿搭</button>
      <button :aria-pressed="mixing" @click="mixing = true">临时搭配</button>
    </div>
    <small v-if="tab === 'outfit' && wearing">当前穿搭 · {{ wearing }}</small>
    <form
      v-if="tab === 'outfit' && mixing && closet?.items.length"
      class="mix"
      @submit.prevent="combine"
    >
      <small v-if="closet.starter"
        >当前衣服还没有独立单品。先用「{{
          closet.starter.name
        }}」搭配，再询问是否愿意换上。</small
      >
      <small>领口和衣袖随整件上衣切换。</small>
      <template v-for="(label, slot) in closet.categories" :key="slot">
        <label v-if="picks(String(slot)).length">
          <span>{{ label }}</span>
          <select
            :value="chosen[slot] ?? ''"
            @change="chosen[slot] = ($event.target as HTMLSelectElement).value"
            :disabled="busy || saving"
          >
            <option
              v-if="['headwear', 'bottom'].includes(String(slot))"
              value=""
            >
              {{ slot === "headwear" ? "不戴头饰" : "不加裙摆" }}
            </option>
            <option
              v-for="piece in picks(String(slot))"
              :key="piece.id"
              :value="piece.id"
            >
              {{ piece.name }}
            </option>
          </select>
        </label>
      </template>
      <div class="buttons">
        <button type="button" :disabled="saving" @click="resetMix">
          重置选择</button
        ><button
          class="apply"
          :disabled="busy || saving || !Object.keys(changes).length"
        >
          询问是否换上
        </button>
      </div>
      <small>只调整当前穿搭，不新增套装。换回整套时会恢复原配单品。</small>
    </form>
    <template v-else>
      <div v-if="tab === 'outfit'" class="item">
        <strong>原装</strong
        ><button
          :disabled="!selected || busy || saving"
          @click="suggest('换回「原装」')"
        >
          {{ !selected ? "穿着中" : "问问能否换回" }}
        </button>
      </div>
      <template v-if="defaults.length">
        <small
          >默认{{ tab === "expression" ? "表情" : "动作" }} · 点击邀请</small
        >
        <div class="presets">
          <button
            v-for="entry in defaults"
            :key="entry.id"
            :disabled="busy || saving"
            @click="
              suggest(
                '做个「' +
                  entry.label +
                  '」' +
                  (tab === 'action' ? '动作' : '表情'),
              )
            "
          >
            <Play />{{ entry.label }}
          </button>
        </div>
        <small v-if="visible.length">自己学会的</small>
      </template>
      <article v-for="item in visible" :key="item.id">
        <div class="item">
          <strong
            >{{ item.name
            }}<small
              v-if="
                item.kind === 'outfit' &&
                closet?.bases.some((b) => b.id === item.id)
              "
              >可临时搭配</small
            ></strong
          >
          <button
            v-if="item.status === 'ready'"
            :disabled="busy || saving || item.id === selected"
            @click="
              suggest(
                (item.kind === 'outfit' ? '换上' : '试试') +
                  '「' +
                  item.name +
                  '」',
              )
            "
          >
            <Play v-if="item.kind !== 'outfit'" />{{
              item.kind === "outfit"
                ? selected === item.id
                  ? "穿着中"
                  : "问问能否换上"
                : "邀请"
            }}
          </button>
          <button
            v-else-if="item.status === 'failed'"
            :disabled="saving"
            @click="choose(item.id, 'retry')"
          >
            <RefreshCw />重试
          </button>
          <small v-else>准备中</small>
        </div>
        <p v-if="item.status === 'failed'">{{ item.phase }}</p>
        <details v-if="item.attempts?.length">
          <summary>检修记录</summary>
          <p v-for="(entry, index) in item.attempts" :key="index">
            {{ new Date(entry.created).toLocaleTimeString() }} ·
            {{ entry.phase }} {{ entry.detail }}
          </p>
        </details>
        <button
          v-if="
            item.status === 'failed' && item.kind === 'outfit' && item.hasDraft
          "
          :disabled="saving"
          @click="choose(item.id, 'repair')"
        >
          从草稿检修并入库
        </button>
        <small v-if="item.status === 'failed' && item.hasDraft"
          >复用已有部件，按通用设置的次数上限自动返修，可能产生费用。通过后保留当前穿搭。</small
        >
        <p v-if="item.status === 'ready' && item.review">{{ item.review }}</p>
      </article>
      <p v-if="!visible.length">
        {{
          tab === "outfit"
            ? "聊天时可以聊聊想穿什么。"
            : "新学会的" +
              tabs.find((t) => t.id === tab)?.title +
              "会收在这里。"
        }}
      </p>
      <small>新单品会先试穿和检视。制作和重试可能产生模型费用。</small>
    </template>
  </section>
</template>
<style scoped>
.switch,
.buttons {
  display: flex;
  gap: 8px;
  margin: 10px 0;
  justify-content: space-between;
}
.switch button {
  flex: 1;
  justify-content: center;
}
.mix {
  display: grid;
  gap: 9px;
}
.mix label {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  align-items: center;
  font-size: 13px;
  color: var(--muted);
}
.mix select,
.mix input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  background: #101226;
  color: #fff1df;
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 10px 12px;
  font: inherit;
  color-scheme: dark;
}
.mix select {
  border-right: 10px solid transparent;
  outline: 1px solid var(--line);
  outline-offset: -1px;
}
.mix .apply {
  background: var(--accent);
  color: #312238;
}
.mix input {
  font-size: 14px;
  margin-top: 6px;
}

.studio-drawer {
  position: absolute;
  z-index: 5;
  right: 16px;
  top: 72px;
  width: min(364px, calc(100% - 32px));
  max-height: calc(100% - 160px);
  overflow: auto;
  padding: 16px 19px 20px;
  border-radius: 22px;
  border: 1px solid var(--line);
  background: #19192df7;
  box-shadow: 0 15px 50px #0e0b2066;
  color: #fff1df;
}
header,
nav,
.item,
button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
header {
  position: static;
  height: auto;
  padding: 0;
  border: 0;
  background: none;
  font: 20px var(--serif);
}
nav {
  margin: 12px 0;
}
nav button {
  flex: 1;
  justify-content: center;
}
button {
  border: 0;
  color: var(--accent);
  background: #ffffff0a;
  border-radius: 14px;
  padding: 7px 10px;
  font-size: 13px;
}
button[aria-pressed="true"] {
  background: var(--accent);
  color: #312238;
}
button:disabled {
  opacity: 0.6;
}
.presets {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
  margin: 9px 0 17px;
}
.presets button {
  justify-content: center;
  padding: 10px 2px;
  gap: 4px;
  font-size: 13px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.presets svg {
  width: 12px;
  height: 12px;
}
.presets button:hover:not(:disabled) {
  background: #ffcc991c;
}
article,
.item {
  padding: 10px 0;
}
article {
  border-top: 1px solid var(--line);
}
p,
small {
  display: block;
  color: var(--muted);
  line-height: 1.65;
  overflow-wrap: anywhere;
  margin: 5px 0;
}
svg {
  width: 16px;
  height: 16px;
}
i {
  width: 5px;
  height: 5px;
  background: currentColor;
  border-radius: 50%;
}
</style>
