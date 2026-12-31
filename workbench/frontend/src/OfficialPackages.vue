<script setup lang="ts">
import { ref, computed } from "vue";
import { PackagePlus, Search } from "lucide-vue-next";
import { types, type Kind } from "./marketTypes";
type Result = {
  id: string;
  name: string;
  status: "installed" | "updated" | "current" | "failed" | "skipped";
  reason?: string;
};
const props = defineProps<{
  type: Kind;
  reload: () => Promise<void>;
  browse?: () => void;
}>();
const busy = defineModel<boolean>("busy", { required: true });
const syncing = ref(false);
const summary = ref("");
const issues = ref<Result[]>([]);
const error = ref("");
const label = computed(() => types[props.type]);
const hints = {
  runtime: "按需安装运行环境。",
  skill: "补齐技能和所需互动素材，保留配置与启停状态。",
  capability: "安装缺少的官方补丁，更新旧版本，保留本地修改。",
  world: "包含配套场景，保留当前存档。",
  story: "补齐故事所需的世界和场景，不自动开始演绎。",
  scene: "安装后可在所属世界使用。",
  asset: "为互动技能安装棋具、牌桌和平板等素材。",
  character: "下载角色包，按需加入通讯录。",
  skin: "下载皮肤，在对应角色的对话页切换。",
  outfit: "下载服装，按需加入对应角色的衣橱。",
  accessory: "下载配饰，按需加入对应角色的衣橱。",
  collection: "包含角色和配套装扮，下载后可选择接收角色。",
};
async function sync() {
  if (busy.value) return;
  busy.value = syncing.value = true;
  error.value = summary.value = "";
  issues.value = [];
  try {
    const response = await fetch("/api/workshop/official", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: props.type }),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "读取官方市场失败。");
    const items: Result[] = data.items;
    const count = (key: Result["status"]) =>
      items.filter((v) => v.status === key).length;
    issues.value = items.filter(
      (v) => v.status === "failed" || v.status === "skipped",
    );
    const result = [
      "新装 " + count("installed"),
      "更新 " + count("updated"),
      "已是最新 " + count("current"),
    ];
    if (count("skipped")) result.push("跳过 " + count("skipped"));
    if (count("failed")) result.push("失败 " + count("failed"));
    summary.value = data.source + " · " + result.join(" · ");
    await props.reload();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = syncing.value = false;
  }
}
</script>
<template>
  <div class="official">
    <div class="summary">
      <div>
        <strong>官方{{ label }}</strong>
        <small>{{ hints[type] }}</small>
      </div>
      <button
        v-if="browse"
        class="btn"
        type="button"
        :disabled="busy"
        @click="browse"
      >
        <Search :size="16" />从市场导入
      </button>
      <button
        type="button"
        class="btn"
        :disabled="busy"
        :aria-label="'一键安装或更新官方' + label"
        @click="sync"
      >
        <PackagePlus :size="16" />{{
          syncing ? "正在同步…" : "一键安装 / 更新"
        }}
      </button>
    </div>
    <small v-if="summary" role="status">{{ summary }}</small>
    <details v-if="issues.length">
      <summary>查看未更新的包（{{ issues.length }}）</summary>
      <div v-for="item in issues" :key="item.id">
        {{ item.name }} · {{ item.reason }}
      </div>
    </details>
    <small v-if="error" role="alert" class="error">{{ error }}</small>
  </div>
</template>
<style scoped>
.official {
  margin: 16px 0;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #ffffff04;
}
.summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.summary > div {
  flex: 1 1 188px;
}
.summary small {
  margin-top: 5px;
}
strong {
  font-size: 14px;
}
small,
details {
  display: block;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.official > small,
details {
  margin: 10px 0 0;
}
details summary {
  cursor: pointer;
  color: var(--accent);
}
details div {
  margin-top: 5px;
}
button {
  white-space: nowrap;
  color: var(--accent);
}
.error {
  color: #ffb7ae;
}
</style>
