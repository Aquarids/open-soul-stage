<script setup lang="ts">
import { platformVersion } from "../../../src/version.mjs";
import { ref, computed, onMounted } from "vue";
import { Download, Upload, History } from "lucide-vue-next";
import OfficialPackages from "./OfficialPackages.vue";
import MarketDialog from "./MarketDialog.vue";
const market = ref<InstanceType<typeof MarketDialog>>();
type Entry = {
  id: number;
  version: string;
  label: string;
  blocked: boolean;
  created: number;
  manifest: number[];
};
type Capability = {
  requires?: Record<string, string>;
  kind: string;
  worlds?: string[];
  group: string;
  name: string;
  description: string;
  active: string[];
};
const query = ref("");
const capabilities = ref<Capability[]>([]);
const groups = computed(() =>
  [
    ...new Set([
      "角色创建",
      "思考与互动",
      "记忆与睡眠",
      "场景与环境",
      "形象与行为",
      "制作与恢复",
      ...capabilities.value.map((c) => c.group),
    ]),
  ].map((name) => ({
    name,
    entries: capabilities.value.filter(
      (x) =>
        x.group === name &&
        [x.group, x.name, x.description, x.kind, ...x.active]
          .join(" ")
          .toLowerCase()
          .includes(query.value.trim().toLowerCase()),
    ),
  })),
);
const programs = [
  {
    kind: "cognition",
    title: "认知疲劳",
    field: "reviseCognition",
    hint: "例如，降低短句闲聊带来的疲劳，让长时间专注更容易感到累。",
  },
  {
    kind: "rest",
    title: "休息与记忆整理调度",
    field: "reviseRest",
    hint: "例如，白天优先小睡半小时，离线积压的经历每批整理 16 条。",
  },
  {
    kind: "initialization",
    title: "初始化流程",
    field: "reviseInitialization",
    hint: "例如，删掉职业题。如果喜欢摄影，追问最喜欢拍什么，再展示一段根据回答生成的小结。",
  },
  {
    kind: "narrative",
    title: "叙事引擎",
    field: "reviseNarrative",
    hint: "例如，优先安排即将结束的活动，避免在同一地点连续发生事件。",
  },
];
const goals = ref<Record<string, string>>({}),
  sources = ref<Record<string, string>>({}),
  canEvolve = ref(false);
function revise(program: (typeof programs)[number]) {
  const goal = goals.value[program.kind]?.trim();
  if (!goal || busy.value) return;
  return refresh(async () => {
    await request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [program.field]: goal }),
    });
    goals.value[program.kind] = "";
    return program.kind === "initialization"
      ? "初始化流程已更新。新建角色时生效。"
      : program.title + "已更新，下次调用时生效。";
  });
}
const schema = ref(1);
const versions = ref<Entry[]>([]),
  current = ref(0);
const busy = ref(false),
  message = ref(""),
  error = ref(""),
  file = ref<HTMLInputElement>();
const selected = computed(() =>
  versions.value.find((v) => v.id === current.value),
);
const url = "/api/checkpoints";
async function request(path: string, init?: RequestInit) {
  const r = await fetch(path, init),
    data = await r.json();
  if (!r.ok) throw Error(data.error || "操作未完成。");
  return data;
}
async function refresh(action?: () => Promise<string>) {
  busy.value = true;
  error.value = "";
  message.value = "";
  try {
    if (action) message.value = await action();
    const state = await request(url);
    capabilities.value = state.capabilities;
    schema.value = state.schemaVersion;
    sources.value = {
      initialization: state.initializationSource,
      narrative: state.narrativeSource,
      cognition: state.cognitionSource,
      rest: state.restSource,
    };
    canEvolve.value = state.canEvolve;
    current.value = state.current;
    versions.value = state.checkpoints;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function upload() {
  const blob = file.value?.files?.[0];
  if (!blob) return;
  file.value!.value = "";
  await refresh(async () => {
    const r = await request(url + "/package", {
      method: "POST",
      body: blob,
    });
    return "已启用 v" + r.version + "，共 " + r.count + " 项能力。";
  });
}
function activate(id: number) {
  return refresh(async () => {
    await request(url, {
      method: "POST",
      body: JSON.stringify({ switchTo: id }),
    });
    return "已切换能力版本。";
  });
}
onMounted(() => refresh());
</script>
<template>
  <section class="panel checkpoint">
    <h2>基础能力</h2>
    <p>
      所有角色共用这些策略。角色学习或天理检修时可以更新策略，通过检查后自动启用，运行异常时回退到上一版。
    </p>
    <div class="overview" v-if="capabilities.length">
      <span>{{ capabilities.length }} 项可进化策略</span>
      <span class="good"
        >{{ capabilities.filter((c) => c.active.length).length }} 项已更新</span
      >
      <span>工作台 v{{ platformVersion }}</span>
      <span>{{ selected ? "补丁 v" + selected.version : "内置版本" }}</span>
    </div>
    <MarketDialog ref="market" @changed="() => refresh()" />
    <OfficialPackages
      type="capability"
      :browse="() => market?.open(['capability'])"
      v-model:busy="busy"
      :reload="() => refresh()"
    />
    <input
      v-model="query"
      type="search"
      aria-label="检索基础能力"
      placeholder="搜索能力名称、分组或功能说明"
    />
    <p v-if="query && !groups.some((g) => g.entries.length)">
      没有匹配的基础能力。
    </p>
    <details
      open
      class="group"
      v-for="group in groups"
      :key="group.name + query"
      v-show="group.entries.length"
    >
      <summary>{{ group.name }} · {{ group.entries.length }}</summary>
      <div class="capability" v-for="cap in group.entries" :key="cap.kind">
        <strong
          >{{ cap.name
          }}<small>{{ cap.worlds?.join(" / ").toUpperCase() }}</small></strong
        >
        <div>
          {{ cap.description
          }}<small v-for="(version, id) in cap.requires" :key="id"
            >运行依赖 · {{ id }} ≥ {{ version }}</small
          >
          <small v-if="cap.active.length"
            >生效中 · {{ cap.active.join("、") }}</small
          >
        </div>
        <span :class="{ good: cap.active.length }">{{
          cap.active.length ? "已更新" : "内置"
        }}</span>
      </div>
      <details
        v-for="program in programs.filter((p) =>
          group.entries.some((c) => c.kind === p.kind),
        )"
        :key="program.kind"
        class="program"
      >
        <summary>修改{{ program.title }}</summary>
        <form @submit.prevent="revise(program)">
          <label
            >想让天理怎么改？<textarea
              v-model="goals[program.kind]"
              maxlength="1500"
              rows="3"
              :placeholder="program.hint"
              :disabled="!canEvolve || busy"
            />
          </label>
          <small v-if="canEvolve"
            >天理会读取当前流程源码和这段要求，最多两次模型请求。检查通过后自动启用，可从下方切回旧版本。</small
          >
          <RouterLink v-else to="/settings/llm/management/evolution"
            >请先启用天理自进化模型</RouterLink
          >
          <button
            class="btn primary"
            :disabled="!canEvolve || busy || !goals[program.kind]?.trim()"
          >
            {{ busy ? "处理中…" : "让天理修改流程" }}
          </button>
        </form>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <p v-if="message" role="status" class="good">{{ message }}</p>
        <details>
          <summary>当前流程源码</summary>
          <pre>{{ sources[program.kind] }}</pre>
        </details>
      </details>
    </details>
    <details>
      <summary>哪些能力由平台管理？</summary>
      <p>
        消息队列、定时唤醒、时间与定位、真实天气查询、文件与网络权限、模型连接和调用权限由平台管理。记忆隔离、存储配额、数据库、沙箱和版本回滚也保持固定。
      </p>
      <p>
        角色建模、骨架渲染、音视频处理和资源读写使用平台实现。唱歌、配乐、视频观看和单独学到的技能在
        <RouterLink to="/settings/workshop">创意工坊</RouterLink> 管理。
      </p>
    </details>
    <h3><History /> 版本管理</h3>
    <p>版本只包含基础补丁。切换后保留角色、记忆、场景和工坊设置。</p>
    <div class="tools">
      <a class="btn primary" :href="url + '/package'" download
        ><Download />导出基础能力</a
      >
      <button class="btn" :disabled="busy" @click="file?.click()">
        <Upload />导入并启用
      </button>
      <input
        type="file"
        hidden
        ref="file"
        accept=".gz,application/gzip"
        @change="upload"
      />
    </div>
    <small
      >仅导入可信的 .checkpoint.json.gz 文件。当前数据库 v{{
        schema
      }}，与基础能力版本分开管理。</small
    >
    <p class="good" role="status" v-if="message">{{ message }}</p>

    <article v-for="row in versions" :key="row.id">
      <div>
        <strong>v{{ row.version }} · {{ row.label }}</strong
        ><small
          >{{ row.manifest.length }} 项基础补丁 ·
          {{ new Date(row.created).toLocaleString() }}</small
        >
      </div>
      <span v-if="row.id === current" class="good">使用中</span>
      <button
        v-else
        class="btn"
        :disabled="busy || row.blocked"
        @click="activate(row.id)"
      >
        {{ row.blocked ? "已隔离" : "切换" }}
      </button>
    </article>
    <article>
      <span>内置基础流程 · 保留工坊配置</span
      ><button
        v-if="selected"
        class="btn"
        :disabled="busy"
        @click="activate(0)"
      >
        切换</button
      ><span v-else class="good">使用中</span>
    </article>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
</template>
<style scoped>
input[type="search"] {
  width: 100%;
  margin-top: 18px;
  box-sizing: border-box;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  color: inherit;
  background: rgba(0, 0, 0, 0.18);
  font: inherit;
}
details.group {
  border-bottom: 0;
  margin-top: 8px;
}
.group > summary {
  color: var(--accent);
  font-weight: 600;
}
.group[open] > summary {
  margin-bottom: 12px;
}

.checkpoint {
  padding: clamp(18px, 4vw, 34px);
}
article,
.tools,
h3 {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
article {
  justify-content: space-between;
}
h2 {
  margin: 0;
}
h3 {
  margin: 32px 0 10px;
}
h3 svg {
  width: 18px;
}
p,
small {
  color: var(--muted);
  line-height: 1.8;
}
small {
  display: block;
  margin-top: 6px;
}
article {
  border-top: 1px solid var(--line);
  padding: 16px 0;
}
.good {
  color: var(--accent);
}
.error {
  color: #ffad9a;
}
input[hidden] {
  display: none;
}
.overview {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
  font-size: 14px;
}
.overview span:last-child {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}
.capability {
  display: grid;
  grid-template-columns: 172px minmax(0, 1fr) 78px;
  align-items: baseline;
  gap: 16px;
  padding: 14px 0;
  border-top: 1px solid var(--line);
  font-size: 14px;
  line-height: 1.65;
}
.capability div,
.capability span:not(.good) {
  color: var(--muted);
}
.capability span {
  text-align: right;
  font-size: 13px;
}
.capability strong {
  font-weight: 500;
}
.capability small {
  margin: 3px 0 0;
  color: var(--accent);
}
h3 {
  font-size: 16px;
  color: var(--accent);
}
details {
  margin-top: 20px;
  padding: 16px 0;
  border-block: 1px solid var(--line);
}
summary {
  cursor: pointer;
}
details a {
  color: var(--accent);
}
.tools {
  margin-bottom: 12px;
}
article > div {
  min-width: 0;
  flex: 1;
  overflow-wrap: anywhere;
}
article > .good,
article > .btn {
  min-width: 78px;
  text-align: center;
  font-size: 14px;
}
@media (max-width: 680px) {
  .capability {
    grid-template-columns: 1fr auto;
    gap: 4px 12px;
  }
  .capability div {
    grid-row: 2;
    grid-column: 1/-1;
  }
  .tools > * {
    flex: 1 1 auto;
  }
  .overview span:last-child {
    margin-left: 0;
  }
}
.program {
  margin: 0;
  border-bottom: 0;
}
.program form {
  display: grid;
  gap: 10px;
  margin-top: 16px;
}
.program textarea,
.program pre {
  display: block;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  background: #111225;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.program textarea {
  font: inherit;
  margin-top: 8px;
  resize: vertical;
}
.program button {
  justify-self: end;
}
</style>
