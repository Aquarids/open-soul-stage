<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { BookOpen, Store } from "lucide-vue-next";
import type { Town } from "./community";
const props = defineProps<{ town: Town; pending: boolean }>();
const emit = defineEmits<{
  apply: [data: Record<string, unknown>];
  browse: [];
}>();
const state = computed(() => props.town.narrative);
const modes = { free: "自由生活", auto: "自主叙事", story: "指定故事" };
const mode = ref(state.value.mode),
  intensity = ref(state.value.intensity),
  id = ref("");
const selected = computed(() =>
  state.value.options.find((s) => s.id === id.value),
);
const synopsis = ref<{
  premise: string;
  outline: string[];
  chapterDays: number;
  days: number;
  setting?: string;
  calendar?: { start: string };
  schedule: {
    id: string;
    chapter: number;
    when: string;
    title: string;
    place: string;
    brief: string;
  }[];
}>();
function chapterLabel(index: number) {
  const book = synopsis.value!;
  if (book.calendar)
    return (
      ((Number(book.calendar.start.slice(0, 2)) - 1 + index) % 12) + 1 + " 月"
    );
  if (book.chapterDays === 1) return "第 " + (index + 1) + " 天";
  const first = index * book.chapterDays + 1;
  const last = Math.min(book.days, (index + 1) * book.chapterDays);
  return "第 " + (index + 1) + " 章 · 第 " + first + "–" + last + " 天";
}
const synopsisError = ref("");
const edition = computed(() =>
  [props.town.universe.current.saveId, id.value, selected.value?.version].join(
    "/",
  ),
);
watch(edition, () => {
  synopsis.value = undefined;
  synopsisError.value = "";
});
async function readStory(e: Event) {
  if (
    !(e.target as HTMLDetailsElement).open ||
    !selected.value ||
    synopsis.value
  )
    return;
  const request = edition.value;
  try {
    synopsisError.value = "";
    const response = await fetch(
      "/api/community?story=" + encodeURIComponent(id.value),
    );
    if (!response.ok) throw Error();
    const data = await response.json();
    if (edition.value === request) synopsis.value = data;
  } catch {
    if (edition.value === request)
      synopsisError.value = "故事暂时无法读取，请重新展开。";
  }
}
const changing = computed(
  () =>
    mode.value !== state.value.mode ||
    (mode.value === "story" &&
      (id.value !== state.value.id ||
        selected.value?.version !== state.value.version)),
);
const reopen = computed(() => !changing.value && !!state.value.finished);
const current = computed(() => state.value.name ?? modes[state.value.mode]);
watch(
  () =>
    [
      props.town.universe.current.saveId,
      state.value.mode,
      state.value.id,
      state.value.intensity,
    ].join("/"),
  () => {
    mode.value = state.value.mode;
    intensity.value = state.value.intensity;
    id.value = state.value.id ?? state.value.options[0]?.id ?? "";
  },
  { immediate: true },
);
watch(
  () => state.value.options.map((s) => s.id).join("/"),
  () => {
    if (!selected.value) id.value = state.value.options[0]?.id ?? "";
  },
);
function submit() {
  emit("apply", {
    op: "narrative",
    mode: mode.value,
    intensity: intensity.value,
    storyId: id.value,
    restart: reopen.value,
  });
}
</script>
<template>
  <details class="story">
    <summary>
      <BookOpen :size="16" />故事演绎<span>{{ current }}</span>
    </summary>
    <div class="controls">
      <small v-if="state.mode !== 'free'"
        >{{
          state.finished
            ? "已完结"
            : town.running
              ? "演绎中"
              : "等待开启自主活动"
        }}<template v-if="state.startsOn && state.day === 0">
          · {{ state.startsOn }} 开始</template
        ><template v-else-if="state.days">
          <template v-if="state.chapterDays && state.day">
            · 第 {{ Math.ceil(state.day / state.chapterDays) }} 章</template
          >
          <template v-if="state.storyDate">
            · 故事日期 {{ state.storyDate }}</template
          >
          · 第 {{ state.day }} / {{ state.days }} 天 · v{{
            state.version
          }}</template
        ></small
      >
      <label
        >模式<select v-model="mode" aria-label="叙事模式">
          <option v-for="(label, k) in modes" :key="k" :value="k">
            {{ label }}
          </option>
        </select></label
      >
      <template v-if="mode === 'story'">
        <select v-if="state.options.length" v-model="id" aria-label="选择故事">
          <option v-for="s in state.options" :value="s.id" :key="s.id">
            {{ s.name }} · v{{ s.version }}
          </option>
        </select>
        <small>{{ selected?.description ?? "当前世界还没有安装故事。" }}</small>
        <details v-if="selected" :key="edition" @toggle="readStory">
          <summary>世界观与故事大纲</summary>
          <small v-if="!synopsis">{{ synopsisError || "读取中…" }}</small>
          <div v-else class="synopsis">
            <p v-if="synopsis.setting">{{ synopsis.setting }}</p>
            <p>{{ synopsis.premise }}</p>
            <details v-for="(chapter, index) in synopsis.outline" :key="index">
              <summary>
                {{ chapterLabel(index) }} ·
                {{
                  synopsis.schedule.length ? "背景与事件窗口" : "含可能的走向"
                }}
              </summary>
              <p>{{ chapter }}</p>
              <article
                v-for="e in synopsis.schedule.filter(
                  (v) => v.chapter === index + 1,
                )"
                :key="e.id"
              >
                <strong>{{ e.title }}</strong>
                <time>{{ e.when }} · {{ e.place }}</time>
                <p>{{ e.brief }}</p>
              </article>
            </details>
          </div>
        </details>
      </template>
      <button class="btn" @click="emit('browse')">
        <Store :size="15" />从市场导入故事
      </button>
      <template v-if="mode !== 'free'">
        <label
          >叙事强度<select v-model="intensity" aria-label="叙事强度">
            <option value="gentle">舒缓</option>
            <option value="normal">适中</option>
            <option value="busy">紧凑</option>
          </select></label
        >
        <small
          >自主活动开启后，天理会根据现场和故事进度，按需安排环境事件或 NPC
          出场。角色自行决定是否参与。</small
        >
      </template>
      <small v-if="changing && state.mode !== 'free' && !state.finished"
        >切换会结束当前演绎，角色经历仍保留。</small
      >
      <button
        class="btn primary"
        :disabled="
          pending ||
          (!changing && !reopen && state.intensity === intensity) ||
          (mode === 'story' && !selected)
        "
        @click="submit"
      >
        {{
          reopen
            ? "重新演绎"
            : mode === "free"
              ? "回到自由生活"
              : "应用叙事设置"
        }}
      </button>
      <small v-if="state.error" role="status">{{ state.error }}</small>
      <details v-if="state.milestones?.length">
        <summary>关键转折 · {{ state.milestones.length }}</summary>
        <p v-for="entry in state.milestones" :key="entry.id">
          <time>第 {{ entry.chapter }} 章</time>{{ entry.fact }}
        </p>
      </details>
      <details v-if="state.history.length">
        <summary>已经发生的事</summary>
        <p v-for="(e, i) in [...state.history].reverse()" :key="e.at + '-' + i">
          <time
            >{{
              new Date(e.at).toLocaleString("zh-CN", {
                timeZone: town.time.zone,
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })
            }}
            ·
            {{
              e.room === "@town"
                ? "小镇道路"
                : town.rooms.find((r) => r.id === e.room)?.name
            }}</time
          >{{ e.fact }}
        </p>
      </details>
    </div>
  </details>
</template>
<style scoped>
.story {
  border: 1px solid var(--line);
  background: #ffffff08;
  padding: 11px 12px;
  border-radius: 12px;
}
summary {
  cursor: pointer;
}
.synopsis {
  max-height: 42vh;
  overflow: auto;
  padding-right: 7px;
}
.synopsis p {
  white-space: pre-line;
  line-height: 1.85;
}
.synopsis article {
  margin: 12px 0;
  padding: 10px 0 0;
  border-top: 1px solid var(--line);
}
.synopsis article time {
  font-size: 12px;
  color: var(--muted);
  margin-top: 3px;
}
.synopsis article p {
  margin-top: 4px;
}
.synopsis details {
  margin-top: 12px;
  color: var(--accent);
}
.story > summary {
  display: flex;
  align-items: center;
  gap: 7px;
}
.story > summary:after {
  content: "";
  width: 6px;
  height: 6px;
  border-right: 1.5px solid;
  border-bottom: 1.5px solid;
  transform: rotate(45deg);
  margin: 0 3px 3px 2px;
}
.story[open] > summary:after {
  transform: rotate(225deg);
  margin-bottom: -3px;
}
summary span {
  color: var(--accent);
  margin-left: auto;
  font-size: 13px;
  max-width: 55%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.controls {
  display: grid;
  gap: 11px;
  margin-top: 14px;
}
.controls label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
select {
  min-width: 0;
  max-width: 100%;
  padding: 7px 32px 7px 11px;
  height: 38px;
  background-color: #17192d;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 10px;
}
label select {
  width: 62%;
}
small,
p {
  color: #c3c5db;
  line-height: 1.6;
}
p {
  font-size: 13px;
  margin: 12px 0 0;
}
time {
  display: block;
  color: var(--accent);
}
</style>
