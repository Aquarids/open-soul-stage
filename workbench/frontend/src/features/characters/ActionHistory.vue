<script setup lang="ts">
import { ref, onBeforeUnmount } from "vue";
type Entry = {
  id: number;
  at: number;
  kind: string;
  title: string;
  itemId?: string;
  item?: {
    id: string;
    name: string;
    condition?: string;
    content?: string;
    stage?: string;
    version: number;
  };
  plan?: { progress?: string; nextStep?: string };
};
const props = defineProps<{ actor: string; save: number; zone: string }>();
const items = ref<Entry[]>([]);
const busy = ref(false);
const error = ref("");
const next = ref<number>();
const time = (at: number) =>
  new Date(at).toLocaleString("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: props.zone,
  });
const controller = new AbortController();
onBeforeUnmount(() => controller.abort());
async function load(before?: number) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  const params = new URLSearchParams({
    records: props.actor,
    save: String(props.save),
  });
  if (before) params.set("before", String(before));
  try {
    const r = await fetch("/api/community?" + params, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!r.ok) throw Error();
    const data = await r.json();
    items.value = before ? [...items.value, ...data.records] : data.records;
    next.value = data.before;
  } catch {
    if (!controller.signal.aborted) error.value = "暂时读不到行动记录";
  } finally {
    busy.value = false;
  }
}
function toggle(e: Event) {
  if ((e.currentTarget as HTMLDetailsElement).open) load();
}
</script>
<template>
  <details class="records" @toggle="toggle">
    <summary>行动记录</summary>
    <div class="history">
      <header>
        <span>{{
          error || (busy ? "读取中…" : items.length ? "按时间倒序" : "尚无记录")
        }}</span><button type="button" :disabled="busy" @click="load()">
          刷新
        </button>
      </header>
      <article v-for="entry in items" :key="entry.id">
        <small
          >{{ time(entry.at)
          }}{{ entry.kind === "failed" ? " · 未执行" : "" }}</small
        >
        <div>
          {{ entry.title }}
          <small v-if="entry.itemId"> · {{ entry.itemId }}</small>
        </div>
        <p v-if="entry.plan?.progress">{{ entry.plan.progress }}</p>
        <p v-if="entry.plan?.nextStep">下一步　{{ entry.plan.nextStep }}</p>
        <details v-if="entry.item?.content || entry.item?.condition">
          <summary>
            查看当时的{{ entry.item.name }} · 第 {{ entry.item.version }} 版
          </summary>
          <small v-if="entry.item.condition">{{ entry.item.condition }}</small>
          <p v-if="entry.item.content">{{ entry.item.content }}</p>
        </details>
      </article>
      <button type="button" v-if="next" :disabled="busy" @click="load(next)">
        更早的记录
      </button>
    </div>
  </details>
</template>
<style scoped>
.records {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 10px 12px;
  line-height: 1.5;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
.history {
  font-size: 13px;
  max-height: min(44vh, 440px);
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
}
article {
  padding: 8px 0;
  border-top: 1px solid var(--line);
}
article summary {
  color: var(--accent);
  margin-top: 4px;
  font-weight: 400;
}
button {
  border: 0;
  color: var(--accent);
  padding: 6px;
  background: none;
  cursor: pointer;
  font: inherit;
}
small,
header {
  color: var(--muted);
}
p {
  margin: 4px 0;
  white-space: pre-wrap;
}
</style>
