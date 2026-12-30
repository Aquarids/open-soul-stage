<script setup lang="ts">
import {
  BookOpen,
  Newspaper,
  ChevronLeft,
  ChevronRight,
  X,
  Download,
} from "lucide-vue-next";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from "vue";
import { paintEdition, type Edition } from "./publicationCard";
const props = defineProps<{
  actor?: string;
  save?: number;
  compact?: boolean;
}>();
type Program = { id: string; name: string };
const programs = ref<Program[]>([]),
  current = ref<Program>(),
  saveId = ref(0);
const preview = ref<HTMLCanvasElement>(),
  popup = ref<HTMLDialogElement>(),
  date = ref(""),
  latest = ref("");
const edition = shallowRef<Edition>(),
  busy = ref(false),
  drawing = ref(false),
  error = ref("");
const quote = ref(-1),
  work = ref(-1),
  search = ref("");
const quotes = computed(
  () => edition.value?.rows.filter((r) => r.kind === "speech") ?? [],
);
const events = computed(
  () =>
    edition.value?.rows.filter((r) =>
      (r.name + r.text + (r.progress ?? "")).includes(search.value.trim()),
    ) ?? [],
);
const empty = computed(
  () => edition.value && !edition.value.hasMaterial && !edition.value.article,
);
let poll: number | undefined;
let seq = 0,
  paint = 0;
function url(options: Record<string, string> = {}) {
  const q = new URLSearchParams(options);
  if (props.actor !== undefined) q.set("actor", props.actor);
  return "/api/publications?" + q;
}
const png = ref("");
const filename = computed(() =>
  edition.value
    ? [edition.value.day, edition.value.title, edition.value.name]
        .join("-")
        .replace(/[\\/<>:"|?*]/g, "-") + ".png"
    : "",
);
function release() {
  if (png.value) URL.revokeObjectURL(png.value);
  png.value = "";
}
function close() {
  window.clearTimeout(poll);
  release();
  seq++;
  paint++;
  popup.value?.close();
  current.value = undefined;
  edition.value = undefined;
  busy.value = false;
  drawing.value = false;
}
onBeforeUnmount(close);
async function catalog() {
  const id = ++seq;
  const r = await fetch(url(), { cache: "no-store" });
  if (!r.ok) throw Error("无法读取可用刊物。");
  const result = await r.json();
  if (id !== seq) return false;
  programs.value = result.programs;
  latest.value = result.latest;
  saveId.value = result.save;
  return true;
}
watch(
  () => [props.actor, props.save],
  () => {
    close();
    programs.value = [];
    void catalog().catch(() => {});
  },
  { immediate: true },
);
async function open(p: Program) {
  current.value = p;
  await nextTick();
  popup.value?.showModal();
  busy.value = true;
  error.value = "";
  try {
    if (!(await catalog())) return;
    date.value = latest.value;
    await load();
  } catch (e) {
    busy.value = false;
    error.value = (e as Error).message;
  }
}
async function load(write = false, refresh = false) {
  window.clearTimeout(poll);
  if (!current.value) return;
  const n = ++seq;
  paint++;
  busy.value = !refresh;
  error.value = "";
  if (!refresh) edition.value = undefined;
  search.value = "";
  quote.value = -1;
  work.value = -1;
  try {
    const r = await fetch(
      url({
        program: current.value.id,
        day: date.value,
        save: String(saveId.value),
      }),
      { cache: "no-store", method: write ? "POST" : "GET" },
    );
    const result = await r.json();
    if (n !== seq) return;
    if (!r.ok) throw Error(result.error || "暂时无法读取记录。");
    edition.value = result;
    if (result.status === "writing")
      poll = window.setTimeout(() => void load(false, true), 2400);
    if (!refresh && popup.value) popup.value.scrollTop = 0;
  } catch (e) {
    if (n === seq) error.value = (e as Error).message;
  } finally {
    if (n === seq) busy.value = false;
  }
}
function shift(days: number) {
  const v = new Date(date.value + "T12:00:00Z");
  if (!Number.isFinite(v.getTime())) return;
  v.setUTCDate(v.getUTCDate() + days);
  date.value = v.toISOString().slice(0, 10);
  void load();
}
watch(
  [edition, quote, work],
  async () => {
    const v = edition.value,
      n = ++paint;
    release();
    if (!v?.article) return;
    drawing.value = true;
    error.value = "";
    try {
      const canvas = document.createElement("canvas");
      await paintEdition(canvas, v, {
        quote: quotes.value[quote.value],
        work: v.works[work.value],
      });
      if (n !== paint || !preview.value) return;
      preview.value.width = canvas.width;
      preview.value.height = canvas.height;
      preview.value.getContext("2d")!.drawImage(canvas, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (n !== paint) return;
      if (!blob) throw Error();
      png.value = URL.createObjectURL(blob);
    } catch {
      if (n === paint) error.value = "图片绘制失败，请重新打开。";
    } finally {
      if (n === paint) drawing.value = false;
    }
  },
  { flush: "post" },
);
</script>
<template>
  <button
    v-for="p in programs"
    :key="p.id"
    class="issue-button"
    :class="{ compact }"
    @click="open(p)"
    type="button"
  >
    <component :is="actor ? BookOpen : Newspaper" :size="17" />{{ p.name
    }}<ChevronRight v-if="!compact" class="next" :size="15" />
  </button>
  <Teleport to="body">
    <dialog
      ref="popup"
      class="edition"
      :aria-label="current?.name"
      @keydown.stop
      @cancel.prevent="close"
      @click.self="close"
    >
      <div class="sheet">
        <header>
          <strong>{{ current?.name }}</strong>
          <div class="dates">
            <button
              @click="shift(-1)"
              :disabled="busy || !date"
              aria-label="前一天"
            >
              <ChevronLeft />
            </button>
            <input
              type="date"
              min="1970-01-01"
              aria-label="选择日期"
              :max="latest"
              :disabled="busy"
              v-model="date"
              @change="date && load()"
            />
            <button
              @click="shift(1)"
              :disabled="busy || date >= latest || !date"
              aria-label="后一天"
            >
              <ChevronRight />
            </button>
          </div>
          <button type="button" aria-label="关闭" @click="close"><X /></button>
        </header>
        <p v-if="error" class="empty">{{ error }}</p>
        <p v-else-if="busy" class="empty">正在整理当天的记录…</p>
        <div v-else-if="empty" class="empty">
          <strong>这一天还没有记录</strong>
          <p>可以选更早的日期。今天的记录会在世界当地时间零点后开放。</p>
        </div>
        <template v-if="edition && !empty">
          <div v-if="!edition.article" class="writing">
            <strong v-if="edition.status === 'writing'"
              >{{ edition.personal ? edition.title : "天理" }}正在撰写{{
                edition.name
              }}…</strong
            >
            <strong v-else-if="edition.status === 'upgrade'"
              >请先在创意工坊更新{{ edition.name }}。</strong
            >
            <template v-else>
              <strong>{{
                edition.status === "failed"
                  ? "上次未能成稿，当天记录仍在。"
                  : "当天的记录已保存，还没有成稿。"
              }}</strong>
              <p>
                {{
                  edition.personal
                    ? "由" +
                      edition.title +
                      "结合自己的经历和记忆撰写，使用灵魂对话模型。"
                    : "天理将根据公开见闻撰写，使用管理模型。"
                }}本次会消耗模型额度。
              </p>
              <button class="save" :disabled="busy" @click="load(true)">
                {{
                  edition.status === "failed"
                    ? "重新撰写"
                    : "补写" + edition.name
                }}
              </button>
            </template>
          </div>
          <template v-else>
            <div class="options">
              <label v-if="edition.works.length"
                >作品<select v-model="work">
                  <option :value="-1">不附正文</option>
                  <option v-for="(w, i) in edition.works" :key="i" :value="i">
                    {{ w.time }}　{{ w.name }}
                  </option>
                </select></label
              >
              <label v-if="quotes.length"
                >原话<select v-model="quote">
                  <option :value="-1">不附发言</option>
                  <option v-for="(r, i) in quotes" :key="i" :value="i">
                    {{ r.time }}　{{ r.name }} · {{ r.text.slice(0, 28) }}
                  </option>
                </select></label
              >
              <a
                v-if="png && !drawing"
                :href="png"
                :download="filename"
                class="save"
                ><Download :size="17" />导出 PNG</a
              >
              <button v-else class="save" disabled>导出 PNG</button>
            </div>
            <small class="hint"
              >分享前请检查正文。图片只包含预览内容，不附下方记录。</small
            >
            <canvas
              ref="preview"
              :aria-label="
                edition.article.title +
                '，' +
                edition.article.by +
                '撰写。' +
                edition.article.paragraphs.join(' ')
              "
              :class="{ drawing }"
            />
          </template>
          <details v-if="edition.rows.length" class="all">
            <summary>当天记录 · {{ edition.rows.length }} 条</summary>
            <input
              type="search"
              aria-label="搜索当天记录"
              v-model="search"
              placeholder="搜索原话、地点或物品"
            />
            <div v-for="(r, i) in events" :key="i" class="record">
              <time>{{ r.time }}</time><b>{{ r.name }}</b
              ><span
                >{{ r.text
                }}<small v-if="r.progress">{{ r.progress }}</small></span
              >
            </div>
            <p v-if="!events.length">没有匹配记录</p>
            <div v-for="(w, i) in edition.works" :key="i" class="work">
              <b>{{ w.name }} · 第 {{ w.version }} 版</b>
              <p>{{ w.content }}</p>
            </div>
          </details>
        </template>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.issue-button {
  display: flex;
  align-items: center;
  gap: 10px;
  background: transparent;
  border: 0;
  text-align: left;
  color: inherit;
  cursor: pointer;
  padding: 10px 12px;
  min-height: 40px;
  font: inherit;
  width: 100%;
  border-radius: 10px;
}
.issue-button:hover {
  background: #ffffff0c;
}
.issue-button.compact {
  font-size: 14px;
  color: var(--accent);
  padding: 8px 17px;
}
.issue-button svg {
  color: var(--accent);
}
.issue-button .next {
  margin-left: auto;
  color: var(--muted);
}
.edition {
  color: #243f51;
  font:
    15px/1.5 -apple-system,
    "PingFang SC",
    sans-serif;
  color-scheme: light;
  background: #f7f6f1;
  border: 0;
  border-radius: 19px;
  box-shadow: 0 28px 80px #0005;
  margin: auto;
  padding: 0;
  width: min(755px, 96vw);
  max-width: 96vw;
  max-height: 92dvh;
  overscroll-behavior: contain;
}
.edition::backdrop {
  background: #10152db8;
  backdrop-filter: blur(5px);
}
.sheet {
  padding: 0 26px 22px;
  min-width: 0;
}
header,
.dates,
.options,
button,
label {
  display: flex;
  align-items: center;
}
header {
  position: sticky;
  top: 0;
  z-index: 1;
  justify-content: space-between;
  background: #f7f6f1;
  border-bottom: 1px solid #dadfdc;
  padding: 15px 0;
  gap: 10px;
}
header strong {
  font: 600 21px var(--serif, serif);
}
.edition button {
  color: inherit;
  cursor: pointer;
  background: transparent;
  border: 0;
  padding: 8px;
  justify-content: center;
  gap: 8px;
  border-radius: 9px;
  font: inherit;
}
.edition button:disabled {
  cursor: default;
  opacity: 0.38;
}
.edition button:hover:not(:disabled) {
  background: #173e5714;
}
header svg {
  width: 19px;
  height: 19px;
}
.edition input,
.edition select {
  max-width: 100%;
  border: 1px solid #c9d4d4;
  border-radius: 8px;
  color: inherit;
  background: #fffefa;
  font: inherit;
  min-width: 0;
  padding: 7px 9px;
}
.dates {
  gap: 2px;
}
.options {
  margin: 15px 0 7px;
  gap: 12px;
  flex-wrap: wrap;
}
.options label {
  font-size: 14px;
  gap: 7px;
  white-space: nowrap;
  flex: 1;
  min-width: 156px;
}
.options select {
  width: 100%;
  max-width: 245px;
  text-overflow: ellipsis;
}
.edition .save {
  display: flex;
  align-items: center;
  gap: 7px;
  border-radius: 9px;
  text-decoration: none;
  margin-left: auto;
  background: #163c52;
  color: #fff;
  padding: 9px 15px;
  font-size: 14px;
}
.edition .save:hover:not(:disabled) {
  background: #265268;
}
.hint {
  color: #60717a;
  margin-bottom: 13px;
  display: block;
}
canvas {
  width: 100%;
  height: auto;
  border-radius: 11px;
  box-shadow: 0 1px 9px #27445616;
  display: block;
}
.drawing {
  visibility: hidden;
}
.all {
  border-top: 1px solid #dadfdc;
  font-size: 14px;
  margin-top: 14px;
  padding-top: 15px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
.all input {
  margin: 15px 0;
}
.record {
  display: grid;
  grid-template-columns: 55px 105px minmax(0, 1fr);
  padding: 11px 0;
  gap: 10px;
  border-top: 1px solid #e1e4de;
  overflow-wrap: anywhere;
}
.record small {
  display: block;
  color: #546c7a;
}
time {
  font-variant-numeric: tabular-nums;
  color: #5a7481;
}
.work {
  background: #fffefa;
  padding: 16px;
  margin: 10px 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.writing {
  padding: 25px 5px 16px;
  line-height: 1.7;
}
.writing p {
  color: #60717a;
}
.empty {
  text-align: center;
  padding: 50px 12px;
}
@media (max-width: 540px) {
  .sheet {
    padding: 0 12px 16px;
  }
  header {
    flex-wrap: wrap;
    padding: 9px 0;
    gap: 4px;
  }
  header strong {
    font-size: 17px;
  }
  .dates {
    order: 3;
    width: 100%;
    justify-content: space-between;
  }
  .dates input {
    flex: 1;
  }
  .record {
    grid-template-columns: 54px auto;
  }
  .record span {
    grid-column: 1/-1;
  }
  .options label {
    min-width: 100%;
  }
  .options select {
    max-width: 100%;
  }
}
</style>
