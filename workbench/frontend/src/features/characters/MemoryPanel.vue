<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from "vue";
import { BookOpen, Moon, Sun, Search, X } from "lucide-vue-next";
type Item = {
  kind?: string;
  who?: string;
  text: string;
  via?: string;
  when?: string;
  first_seen?: number;
  mentions?: number;
  days?: number;
  source?: number;
  end_source?: number;
  from?: number;
  to?: number;
};
type Development = {
  traits: {
    facet: string;
    name: string;
    tendency: string;
    practice: string;
    strength: number;
    at: number;
  }[];
  relationships: {
    target: string;
    name: string;
    trust: number;
    closeness: number;
    reliance: number;
    caution: number;
    impression: string;
    practice: string;
    at: number;
  }[];
  reflections: {
    at: number;
    insight: string;
    basis: { time: string; who: string; excerpt: string }[];
    changed: string[];
  }[];
};
const axes = {
  trust: "信任",
  closeness: "亲近",
  reliance: "依赖",
  caution: "戒备",
} as const;
type Status = {
  development: Development;
  used: number;
  limit: number;
  quota: number | null;
  short: number;
  long: number;
  pending: number;
  asleep: boolean;
  organizing: boolean;
  backlog: number;
  retryAt: number;
  cognition: { percent: number; feeling: string; awakeMinutes: number };
  until: number;
  last: number;
  note: string;
  recent: Item[];
  window: number;
};
const props = defineProps<{
  id: string;
  name: string;
  zone?: string;
  busy: boolean;
  asleep?: boolean;
}>();
const emit = defineEmits<{ changed: [] }>();
const path = "/api/profiles/" + props.id + "/memory";
const status = ref<Status>(),
  open = ref(false),
  query = ref(""),
  hits = ref<Item[]>(),
  saving = ref(false),
  error = ref(""),
  limit = ref<number | string>("");
const size = (n: number) =>
  n >= 1073741824
    ? (n / 1073741824).toFixed(2) + " GiB"
    : n >= 1048576
      ? (n / 1048576).toFixed(1) + " MiB"
      : (n / 1024).toFixed(1) + " KiB";
const date = (n: number | string) =>
  new Date(n).toLocaleString("zh-CN", {
    timeZone: props.zone,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
let timer = 0,
  seq = 0,
  disposed = false;
async function sync(op = "") {
  const version = ++seq;
  clearTimeout(timer);
  if (op) saving.value = true;
  try {
    const response = await fetch(
      path + (op ? "/" + op : ""),
      op
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: query.value.trim(),
              value: limit.value === "" ? null : Number(limit.value),
            }),
          }
        : {},
    );
    if (!response.ok) throw Error();
    const data = await response.json();
    if (disposed || version !== seq) return;
    error.value = "";
    if (op === "search") hits.value = data.items;
    else {
      const before = status.value;
      status.value = data;
      if (!before || op === "quota") limit.value = data.quota ?? "";
      if (
        op === "sleep" ||
        op === "wake" ||
        (before?.asleep !== undefined && before.asleep !== data.asleep)
      )
        emit("changed");
    }
  } catch {
    if (!disposed) error.value = "记忆暂时无法更新，请稍后重试。";
  } finally {
    if (!disposed && version === seq) {
      saving.value = false;
      if (status.value?.organizing || status.value?.backlog || open.value)
        timer = window.setTimeout(
          () => sync(),
          status.value?.organizing ? 2600 : 30000,
        );
    }
  }
}
watch(open, (shown) => {
  if (shown && !saving.value) void sync();
});
watch(
  () => props.asleep,
  () => {
    if (!saving.value) void sync();
  },
);
watch(
  () => props.busy,
  (b) => {
    if (!b && !saving.value) void sync();
  },
);
onMounted(() => void sync());
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(timer);
});
defineExpose({
  toggle: () => {
    if (!saving.value && !props.busy && status.value)
      void sync(status.value.asleep ? "wake" : "sleep");
  },
});
</script>
<template>
  <section class="memory">
    <div class="tools">
      <button @click="open = !open" :aria-expanded="open">
        <BookOpen />记忆<span v-if="status"
          >{{ status.short }} 短期 · {{ status.long }} 长期</span
        >
      </button>
      <button
        :disabled="busy || saving || !status"
        @click="sync(status?.asleep ? 'wake' : 'sleep')"
      >
        <component :is="status?.asleep ? Sun : Moon" />{{
          status?.asleep ? "唤醒" : "睡觉"
        }}
      </button>
    </div>
    <small v-if="error" role="alert">{{ error }}</small>
    <small v-else-if="status && (status.asleep || status.backlog)">
      <template v-if="status.asleep"
        >睡眠中 · {{ date(status.until) }} 醒来</template
      >
      <template v-if="status.backlog"
        >{{ status.asleep ? " · " : ""
        }}{{
          status.organizing ? "正在整理记忆与反思" : "整理暂停，等待自动续跑"
        }}
        · 剩余 {{ status.backlog }} 次</template
      >
    </small>
    <div v-if="open && status" class="detail">
      <div class="tools">
        <strong>{{ name }}的记忆</strong
        ><button aria-label="收起记忆" @click="open = false"><X /></button>
      </div>
      <div class="tools">
        <strong>认知疲劳</strong>
        <span
          >{{ status.asleep ? "休息中" : status.cognition.feeling }} ·
          {{ status.cognition.percent }}%</span
        >
      </div>
      <progress
        aria-label="认知疲劳"
        :value="status.cognition.percent"
        max="100"
      />
      <small
        >达到 90% 时，{{ name }} 会决定休息多久。<template
          v-if="status.backlog && status.retryAt && !status.organizing"
          >下次重试 {{ date(status.retryAt) }}。</template
        ></small
      >
      <small
        >{{ size(status.used) }} / {{ size(status.limit) }} · 最近
        {{ status.window }} 条原话</small
      >
      <progress
        aria-label="已用记忆容量"
        :value="status.used"
        :max="status.limit"
      />
      <details v-if="status.development">
        <summary>
          后天性格与习惯 · {{ status.development.traits.length }}
        </summary>
        <small v-if="!status.development.traits.length"
          >睡眠时根据自己的经历形成倾向，保留原有性格设定。</small
        >
        <article v-for="trait in status.development.traits" :key="trait.name">
          <strong>{{ trait.name }}</strong>　<small
            >{{ trait.facet }} · {{ trait.strength }} / 5</small
          >
          <p>{{ trait.tendency }}</p>
          <small>{{ trait.practice }}</small>
        </article>
      </details>
      <details v-if="status.development">
        <summary>
          我眼中的关系 · {{ status.development.relationships.length }}
        </summary>
        <small
          >这是{{ name }}自己的感受，对方可能有不同的看法。各项变化以 0
          为起点。</small
        >
        <article v-for="r in status.development.relationships" :key="r.target">
          <strong>{{ r.target === "user" ? "你" : r.name }}</strong>　<small>{{
            date(r.at)
          }}</small>
          <p>{{ r.impression }}</p>
          <div class="axes">
            <span v-for="(label, k) in axes" :key="k"
              >{{ label }} {{ r[k] > 0 ? "+" : "" }}{{ r[k] }}</span
            >
          </div>
          <small>{{ r.practice }}</small>
        </article>
      </details>
      <details v-if="status.development">
        <summary>
          睡前反思 · {{ status.development.reflections.length }}
        </summary>
        <small v-if="!status.development.reflections.length"
          >有新经历时，开启灵魂模型整理后可以在这里看到反思。</small
        >
        <article
          v-for="record in status.development.reflections"
          :key="record.at"
        >
          <small>{{ date(record.at) }}</small>
          <p>{{ record.insight }}</p>
          <details v-if="record.basis.length">
            <summary>相关经历</summary>
            <p v-for="(basis, i) in record.basis" :key="i">
              <small>{{ date(basis.time) }} · {{ basis.who }}</small
              ><br />{{ basis.excerpt }}
            </p>
          </details>
          <small>{{
            record.changed.join(" · ") || "这次没有改变原来的看法"
          }}</small>
        </article>
      </details>
      <form @submit.prevent="sync('search')">
        <input
          v-model="query"
          maxlength="160"
          placeholder="搜索人、地点或经历"
          aria-label="搜索记忆"
          @input="hits = undefined"
        /><button :disabled="saving || !query.trim()" aria-label="搜索">
          <Search />
        </button>
      </form>
      <details>
        <summary>单独设置容量</summary>
        <form @submit.prevent="sync('quota')">
          <input
            v-model="limit"
            type="number"
            min="1"
            max="16384"
            step="1"
            placeholder="跟随通用设置"
            aria-label="记忆容量"
          />MiB<button :disabled="saving">保存</button>
        </form>
        <small>留空跟随通用设置。调低容量可能淘汰较弱的记忆。</small>
      </details>
      <small v-if="status.last"
        >{{ date(status.last) }} · {{ status.note }}</small
      >
      <small
        >{{
          status.pending
        }}
        条待整理。每次入睡时按时间顺序整理，醒来后可继续。使用灵魂模型可能产生费用。</small
      >
      <h3>{{ hits ? "关联记忆" : "最近整理" }}</h3>
      <small v-if="!(hits ?? status.recent).length">{{
        hits ? "没有找到相关记忆。" : "睡醒后，可以在这里回看整理过的经历。"
      }}</small>
      <article v-for="(item, index) in hits ?? status.recent" :key="index">
        <small
          >{{ item.kind ?? item.who }} ·
          {{ date(item.when ?? item.first_seen ?? 0)
          }}<template v-if="item.via">
            · 关联「{{ item.via }}」</template
          ></small
        >
        <p>{{ item.text }}</p>
        <small v-if="item.mentions && item.mentions > 1"
          >关联 {{ item.mentions }} 次 · {{ item.days }} 天　</small
        ><small
          >来源 #{{ item.from ?? item.source
          }}<template
            v-if="(item.to ?? item.end_source) !== (item.from ?? item.source)"
          >
            – #{{ item.to ?? item.end_source }}</template
          ></small
        >
      </article>
    </div>
  </section>
</template>
<style scoped>
.memory {
  flex: none;
  border-bottom: 1px solid var(--line);
  padding: 7px 15px;
  color: var(--text);
  max-height: 65%;
  overflow: auto;
  font-size: 13px;
}
.tools,
form,
button {
  display: flex;
  align-items: center;
  gap: 7px;
}
.tools {
  justify-content: space-between;
}
.memory button {
  padding: 6px 4px;
  background: transparent;
  color: var(--accent);
  border: none;
  font-size: 13px;
  flex: none;
}
.memory svg {
  width: 15px;
  height: 15px;
}
span,
small {
  font-size: 11px;
  color: var(--muted);
  line-height: 1.65;
}
.detail {
  display: grid;
  gap: 9px;
  padding: 12px 2px;
  min-width: 0;
}
progress {
  width: 100%;
  height: 5px;
  accent-color: var(--accent);
}
input {
  padding: 9px;
  min-width: 0;
  width: 100%;
  font-size: 13px;
}
.axes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin: 4px 0;
}
.axes span {
  color: var(--accent);
}
summary {
  cursor: pointer;
  color: var(--accent);
}
h3 {
  font: 500 16px var(--serif);
  margin: 6px 0 0;
}
article {
  padding: 10px 0;
  border-top: 1px solid var(--line);
  overflow-wrap: anywhere;
}
p {
  margin: 4px 0;
  line-height: 1.65;
  white-space: pre-wrap;
}
</style>
