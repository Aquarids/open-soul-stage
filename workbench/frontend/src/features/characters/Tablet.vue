<script setup lang="ts">
import { computed, ref, shallowRef, watch, onBeforeUnmount } from "vue";
import {
  Tablet,
  Search,
  BookOpen,
  Video,
  ArrowUpRight,
  X,
  ChevronLeft,
  LoaderCircle,
} from "lucide-vue-next";
type EventRow = {
  id: string;
  at: number;
  kind: "search" | "video" | "reading";
  title: string;
  url?: string;
  detail?: string;
  frame?: string;
  start?: number;
  end?: number;
  status: "active" | "done" | "failed";
  sources?: { title: string; url: string; opened?: boolean }[];
};
type Data = {
  rev: string;
  shape: "square" | "round";
  theme: Record<string, string>;
  rows: EventRow[];
};
const props = defineProps<{
  owner: string;
  name: string;
  scope: "chat" | "world";
  save?: number;
}>();
const device = shallowRef<Data>();
const open = ref(false),
  selected = ref(""),
  lastSeen = ref("");
const latest = computed(() => device.value?.rows[0]);
const current = computed(
  () => device.value?.rows.find((a) => a.id === selected.value) ?? latest.value,
);
const unread = computed(
  () => latest.value && latest.value.id !== lastSeen.value,
);
const labels = { search: "联网检索", video: "观看视频", reading: "阅读" };
const active = { search: "正在搜索", video: "正在看视频", reading: "正在阅读" };
const icons = { search: Search, video: Video, reading: BookOpen };
const clock = (t: number) =>
  new Date(t).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const time = (v: number) =>
  Math.floor(v / 60) + ":" + String(Math.floor(v % 60)).padStart(2, "0");
const scroll = ref<HTMLElement>();
watch(
  () => current.value?.id,
  () => scroll.value?.scrollTo(0, 0),
);
const colors = computed(() =>
  Object.fromEntries(
    Object.entries(device.value?.theme ?? {}).map(([k, v]) => [
      "--screen-" + k,
      v,
    ]),
  ),
);
function toggle() {
  open.value = !open.value;
  if (open.value) {
    selected.value = "";
    lastSeen.value = latest.value?.id ?? "";
  }
}
let timer: number, controller: AbortController | undefined;
async function refresh() {
  window.clearTimeout(timer);
  controller?.abort();
  if (!props.owner) return;
  const token = (controller = new AbortController());
  const params = new URLSearchParams({
    owner: props.owner,
    scope: props.scope,
    rev: device.value?.rev ?? "",
  });
  try {
    const r = await fetch("/api/screen?" + params, {
      signal: token.signal,
      cache: "no-store",
    });
    if (r.status === 304) return;
    const data: Data | undefined =
      r.ok && r.status !== 204 ? await r.json() : undefined;
    if (token.signal.aborted) return;
    device.value = data;
    if (!data) open.value = false;
    if (open.value && !selected.value) lastSeen.value = latest.value?.id ?? "";
  } catch {
    if (!token.signal.aborted) device.value = undefined;
  } finally {
    if (!token.signal.aborted)
      timer = window.setTimeout(
        refresh,
        document.hidden || !device.value
          ? 10000
          : open.value || latest.value?.status === "active"
            ? 1200
            : 3500,
      );
  }
}
watch(
  () => [props.owner, props.scope, props.save],
  () => {
    device.value = undefined;
    open.value = false;
    selected.value = "";
    lastSeen.value = "";
    void refresh();
  },
  { immediate: true },
);
function escape(e: KeyboardEvent) {
  if (open.value && e.key === "Escape") {
    e.stopPropagation();
    toggle();
  }
}
watch(open, (v) =>
  v
    ? window.addEventListener("keydown", escape, true)
    : window.removeEventListener("keydown", escape, true),
);
onBeforeUnmount(() => {
  controller?.abort();
  window.clearTimeout(timer);
  window.removeEventListener("keydown", escape, true);
});
</script>
<template>
  <button
    v-if="device"
    type="button"
    class="launcher"
    :class="scope"
    :title="name + '的平板'"
    :aria-label="name + '的平板'"
    :aria-expanded="open"
    @click="toggle"
  >
    <Tablet :size="16" /><span>{{
      latest?.status === "active" ? active[latest.kind] : "平板"
    }}</span>
    <span
      v-if="latest && (scope === 'chat' || latest.status === 'active')"
      class="hint"
      >{{ latest.title }}</span
    >
    <span v-if="unread || latest?.status === 'active'" class="signal"></span>
  </button>
  <Teleport to="body">
    <section
      v-if="device && open"
      role="dialog"
      :aria-label="name + '的平板'"
      class="device"
      :class="device.shape"
      :style="colors"
    >
      <div class="glass">
        <header>
          <button
            type="button"
            v-if="selected"
            @click="
              selected = '';
              lastSeen = latest?.id ?? '';
            "
            aria-label="回到最新"
          >
            <ChevronLeft :size="18" />
          </button>
          <Tablet v-else :size="18" /><strong>{{ name }}的平板</strong>
          <small>{{ scope === "chat" ? "私聊" : "世界" }}</small>
          <button type="button" @click="toggle" aria-label="收起平板">
            <X :size="18" />
          </button>
        </header>
        <div v-if="!current" class="empty">
          <BookOpen :size="34" :stroke-width="1.5" />
          <strong>暂无使用记录</strong>
          <p>搜索的关键词、网页来源和看过的视频片段会出现在这里。</p>
        </div>
        <div v-else class="scroll" ref="scroll">
          <article :key="current.id">
            <div class="meta">
              <component :is="icons[current.kind]" :size="16" />{{
                labels[current.kind]
              }}<span>·</span>{{ clock(current.at) }}
            </div>
            <h3>{{ current.title }}</h3>
            <img
              v-if="current.frame"
              :src="'data:image/jpeg;base64,' + current.frame"
              alt="视频片段预览"
            />
            <div class="meta" v-if="current.kind === 'video'">
              <span v-if="current.end !== undefined"
                >{{ time(current.start ?? 0) }} – {{ time(current.end) }} ·
                无声片段</span
              >
              <a
                v-if="current.url"
                :href="current.url"
                target="_blank"
                rel="noopener noreferrer"
                >打开原视频 <ArrowUpRight :size="14"
              /></a>
            </div>
            <p v-if="current.status === 'active'" class="meta">
              <LoaderCircle class="spin" :size="16" />{{
                active[current.kind]
              }}…
            </p>
            <p v-else-if="current.status === 'failed'">这次没有取得结果。</p>
            <p v-else class="body">{{ current.detail }}</p>
            <a
              class="source"
              v-for="link in current.sources"
              :key="link.url"
              :href="link.url"
              target="_blank"
              rel="noopener noreferrer"
            >
              <small>{{ link.opened ? "已打开" : "来源" }}</small><span>{{
                link.title
              }}</span
              ><ArrowUpRight :size="14" />
            </a>
          </article>
          <nav v-if="device.rows.length > 1" aria-label="最近记录">
            <strong>最近使用</strong>
            <button
              v-for="row in device.rows.filter((r) => r.id !== current?.id)"
              :key="row.id"
              type="button"
              @click="selected = row.id"
            >
              <component :is="icons[row.kind]" :size="16" /><span>{{
                row.title
              }}</span
              ><small>{{ clock(row.at) }}</small>
            </button>
          </nav>
        </div>
        <footer>只保留本次服务运行期间最近 12 条记录</footer>
      </div>
    </section>
  </Teleport>
</template>
<style scoped>
.launcher {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  pointer-events: auto;
  font: inherit;
  font-size: 13px;
  color: var(--accent, #ffdbab);
}
.launcher.world {
  background: #17182aeb;
  border: 1px solid #ffffff32;
  min-height: 42px;
  border-radius: 22px;
  padding: 0 14px;
}
.launcher.world .hint {
  max-width: min(160px, 22vw);
  color: #e2dcfa;
}
.launcher.chat {
  width: 100%;
  min-width: 0;
  flex: none;
  padding: 9px 18px;
  background: #ffffff03;
  border: 0;
  border-bottom: 1px solid var(--line);
}
.signal {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #7ad7cc;
  flex: none;
}
.launcher .hint,
nav button span,
header strong {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
}
.hint {
  color: var(--muted);
  margin-left: 8px;
}
.device {
  position: fixed;
  z-index: 100;
  inset: auto clamp(12px, 3vw, 42px) clamp(18px, 10vh, 92px) auto;
  box-sizing: border-box;
  width: min(382px, calc(100vw - 30px));
  max-height: min(610px, 78dvh);
  display: flex;
  background: var(--screen-frame);
  border: 2px solid var(--screen-edge);
  padding: 13px 9px 10px;
  border-radius: 28px;
  box-shadow:
    0 20px 65px #0b10274a,
    inset 0 1px 1px #ffffff35;
  color: var(--screen-ink);
  font:
    14px/1.6 system-ui,
    sans-serif;
  overflow: hidden;
}
.device:before {
  content: "";
  position: absolute;
  top: 4px;
  left: 50%;
  width: 5px;
  height: 5px;
  background: var(--screen-edge);
  border-radius: 100%;
}
.glass {
  background: var(--screen-surface);
  border-radius: 18px;
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.device.square {
  border-radius: 18px;
}
.square .glass {
  border-radius: 9px;
}
header,
.meta,
a,
.device button {
  display: flex;
  align-items: center;
  gap: 8px;
}
header {
  flex: none;
  padding: 10px 13px;
  background: #ffffff96;
  border-bottom: 1px solid #0001;
}
.device button {
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: none;
  padding: 6px;
  border: 0;
  border-radius: 9px;
}
.device button:hover,
.device a:hover {
  background: #00000009;
}
.device small,
footer,
.device .meta {
  color: var(--screen-muted);
  font-size: 12px;
}
.device .meta {
  flex-wrap: wrap;
}
.scroll {
  max-height: 490px;
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  scrollbar-width: thin;
}
article,
nav {
  padding: 16px 18px;
}
.device h3 {
  margin: 9px 0 13px;
  color: inherit;
  font: 600 18px/1.45 system-ui;
}
.device img {
  width: 100%;
  max-height: 178px;
  object-fit: contain;
  background: var(--screen-frame);
  border-radius: 10px;
}
.device p {
  margin: 12px 0;
  white-space: pre-line;
}
.device a {
  color: var(--screen-accent);
  text-decoration: none;
}
.source {
  font-size: 13px;
  padding: 7px 0;
  border-top: 1px solid #0001;
}
.source span {
  flex: 1;
}
nav {
  background: #fff8;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}
nav button {
  min-width: 0;
}
nav strong {
  font-size: 13px;
  margin: 0 0 2px 6px;
}
footer {
  text-align: center;
  padding: 7px 0;
  border-top: 1px solid #0001;
  font-size: 11px;
}
.empty {
  text-align: center;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 8px;
  padding: 40px;
  min-height: 240px;
}
.empty p {
  color: var(--screen-muted);
}
.spin {
  animation: rotate 1.2s linear infinite;
}
@keyframes rotate {
  to {
    transform: rotate(1turn);
  }
}
</style>
