<script setup lang="ts">
import { ref, onBeforeUnmount } from "vue";
import { GraduationCap, X } from "lucide-vue-next";
const props = defineProps<{ owner: string }>(),
  emit = defineEmits<{ changed: [] }>();
const types: Record<string, string> = {
  placement: "物件定位代码",
  workflow: "组合技能",
  skill: "新技能",
  thought: "思考前的提醒",
  world: "世界表现",
};
type Version = {
  id: number;
  kind: string;
  title: string;
  status: string;
  fault?: string;
  parent?: number;
  created: number;
  patch: unknown;
  steps: unknown;
  sources: { title: string; url: string }[];
};
type Checkpoint = {
  id: number;
  parent: number;
  label: string;
  created: number;
  manifest: number[];

  trigger: string;
  blocked: boolean;
};
const triggers: Record<string, string> = {
  autonomous: "自主学习",
  gap: "对话补全",
  repair: "自动修复",
  fault: "故障回滚",
  manual: "手动保存",
  rollback: "回滚",
  import: "导入",
  addon: "创意工坊",
};
const label = ref("");
const modal = ref<HTMLDialogElement>(),
  busy = ref(false),
  error = ref(""),
  state = ref<{
    canStudy?: boolean;
    current: number;
    checkpoints: Checkpoint[];
    runtime?: string;
    versions: Version[];
    refusal?: string;
    pending?: string;
    error?: string;
  }>({
    versions: [],
    current: 0,
    checkpoints: [],
  });
let timer = 0;
function stop() {
  window.clearTimeout(timer);
}
onBeforeUnmount(stop);
async function sync(body?: unknown) {
  if (busy.value) return;
  stop();
  busy.value = true;
  error.value = "";
  try {
    const r = await fetch(
      body &&
        typeof body === "object" &&
        ("rollback" in body || "switchTo" in body || "checkpoint" in body)
        ? "/api/checkpoints"
        : "/api/profiles/" + props.owner + "/growth",
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {},
    );
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "读取能力失败");
    if ((state.value.pending && !data.pending) || (body && !data.pending))
      emit("changed");
    state.value = data;
    if (data.pending && modal.value?.open)
      timer = window.setTimeout(() => sync(), 1800);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function open() {
  modal.value?.showModal();
  void sync();
}
defineExpose({ open });
</script>
<template>
  <dialog ref="modal" aria-label="学习与能力" @close="stop">
    <header>
      <GraduationCap /><strong>学习与能力</strong
      ><button aria-label="关闭" @click="modal?.close()"><X /></button>
    </header>
    <section>
      <p>
        角色可以自己选题，也可以今天不学。天理会检索资料、实现能力，通过检查后自动启用。
      </p>
      <button
        class="start"
        :disabled="busy || !!state.pending || state.canStudy === false"
        @click="sync({ autonomous: true })"
      >
        {{ state.pending || "自主学习" }}
      </button>
      <small>{{
        state.canStudy === false
          ? "学习已暂停，请启用天理的自进化与管理模型。"
          : "角色愿意后才会检索和更新。也可以直接在对话中提出需要的能力。"
      }}</small>
    </section>
    <p v-if="state.refusal" role="status">「{{ state.refusal }}」</p>
    <h3>基础能力 · {{ state.current ? "#" + state.current : "基础版本" }}</h3>
    <small
      >此处的基础能力版本由所有角色共用。切换时会保留各自的聊天、记忆和房间布置。</small
    >
    <form
      @submit.prevent="
        sync({ checkpoint: label });
        label = '';
      "
    >
      <input
        v-model.trim="label"
        maxlength="60"
        placeholder="给当前进度起个名字"
      />
      <button :disabled="busy || !label">保存存档</button>
    </form>
    <article v-for="cp in state.checkpoints" :key="cp.id">
      <div>
        <strong>#{{ cp.id }} · {{ cp.label }}</strong
        ><button
          v-if="cp.id !== state.current"
          :disabled="busy || cp.blocked"
          @click="sync({ switchTo: cp.id })"
        >
          {{ cp.blocked ? "已隔离" : "切换" }}</button
        ><span v-else>使用中</span>
      </div>
      <small
        >{{ triggers[cp.trigger] }} · 来自
        {{ cp.parent ? "#" + cp.parent : "基础版本" }} ·
        {{ cp.manifest.length }} 项基础补丁 ·
        {{ new Date(cp.created).toLocaleString() }}</small
      >
      <details v-if="cp.manifest.length">
        <summary>包含的能力</summary>
        <small
          v-for="v in state.versions.filter((v) => cp.manifest.includes(v.id))"
          :key="v.id"
          style="display: block"
          >#{{ v.id }} · {{ v.title }}</small
        >
      </details>
    </article>
    <article>
      <div>
        <strong>基础版本</strong
        ><button
          :disabled="busy || !state.current"
          @click="sync({ switchTo: 0 })"
        >
          回到基础版本
        </button>
      </div>
      <small>{{ state.runtime }} · 内置基础流程，保留工坊配置</small>
    </article>
    <p v-if="error || state.error" role="alert">{{ error || state.error }}</p>
    <h3>版本记录</h3>
    <small v-if="!state.versions.length">还没有学过的内容。</small>
    <article v-for="v in state.versions" :key="v.id">
      <strong>{{ v.title }}</strong>
      <small v-if="v.fault">{{
        v.fault === "code_fault"
          ? "代码运行异常"
          : v.fault === "numeric_fault"
            ? "计算结果超出范围"
            : v.fault === "invalid_workflow"
              ? "组合步骤无效"
              : "世界参数越界"
      }}</small>
      <small
        >{{ types[v.kind] ?? "基础策略" }} · #{{ v.id }} ·
        {{ new Date(v.created).toLocaleString() }}</small
      >
      <div>
        <span>{{
          v.status === "active"
            ? "使用中"
            : v.status === "failed"
              ? "故障已回滚"
              : v.status === "disabled"
                ? "已停用"
                : "历史版本"
        }}</span><button
          v-if="v.status === 'active'"
          :disabled="busy || !!state.pending"
          @click="sync({ rollback: v.id })"
        >
          {{ v.parent ? "回滚到 #" + v.parent : "停用" }}
        </button>
      </div>
      <details>
        <summary>查看规则、补丁和来源</summary>
        <small>当前版本的规则</small>
        <pre>{{ JSON.stringify(v.steps, null, 2) }}</pre>
        <small>本次改动</small>
        <pre>{{ JSON.stringify(v.patch, null, 2) }}</pre>
        <a
          v-for="link in v.sources"
          :key="link.url"
          :href="link.url"
          target="_blank"
          rel="noopener noreferrer"
          >{{ link.title }}</a
        >
      </details>
    </article>
  </dialog>
</template>
<style scoped>
section {
  display: grid;
  gap: 8px;
}
dialog {
  width: min(460px, 94vw);
  max-height: 85dvh;
  padding: 22px;
  color: #fff1df;
  background: #1a1b32;
  border: 1px solid var(--line);
  border-radius: 20px;
  overflow: auto;
}
dialog::backdrop {
  background: #07081299;
}
header,
article div {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0;
  min-height: 0;
  background: none;
  border: 0;
}
header strong {
  font-size: 19px;
}
button {
  margin-left: auto;
  color: var(--accent);
  background: transparent;
  border: none;
  cursor: pointer;
}
form,
article {
  display: grid;
  gap: 10px;
  margin-top: 16px;
}
article {
  padding-top: 14px;
  border-top: 1px solid var(--line);
  overflow-wrap: anywhere;
}
input,
select {
  width: 100%;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
}
input {
  margin-top: 6px;
}
.start {
  padding: 10px 18px;
  border-radius: 20px;
  background: var(--accent);
  color: #211c32;
}
small,
summary {
  color: var(--muted);
}
summary {
  cursor: pointer;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
a {
  display: block;
  color: var(--accent);
  margin-top: 5px;
}
p {
  color: #ffc1a1;
}
h3 {
  margin: 20px 0 6px;
}
button:disabled {
  opacity: 0.6;
}
</style>
