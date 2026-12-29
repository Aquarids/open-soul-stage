<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import {
  Store,
  Download,
  Upload,
  Plus,
  Trash2,
  MessagesSquare,
  ArrowRight,
} from "lucide-vue-next";
import { endpoint, overview, phases, type Summary } from "../avatar/api";
import { creationPath, list, remove, type Profile } from "./data";
const error = ref("");
const items = ref(
  await list().catch(() => {
    error.value = "无法读取伙伴，请刷新重试。";
    return [] as Profile[];
  }),
);
const states = ref<Record<string, Summary>>({});
const warning = ref("");
const picker = ref<HTMLInputElement>(),
  importing = ref(false),
  packageNotice = ref("");
async function importCharacter(e: Event) {
  const input = e.target as HTMLInputElement,
    file = input.files?.[0];
  input.value = "";
  if (!file || importing.value) return;
  if (
    !confirm(
      "导入会新建独立角色，包含对话、记忆和日程。当前工作台的代码版本保持不变。请只导入可信角色包。继续吗？",
    )
  )
    return;
  importing.value = true;
  packageNotice.value = "";
  try {
    const r = await fetch("/api/character-packages", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    });
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "导入未完成");
    items.value = await list();
    await sync();
    error.value = "";
    packageNotice.value =
      "已导入「" + (data.name || "未命名") + "」，原角色未改动。";
  } catch (err) {
    packageNotice.value =
      err instanceof Error ? err.message : "无法导入角色包。";
  } finally {
    importing.value = false;
  }
}
function download(p: Profile) {
  if (
    confirm(
      "角色包包含私人对话、记忆、录音和角色素材，文件未加密，请妥善保存。确定导出吗？",
    )
  )
    window.location.assign("/api/character-packages/" + p.id);
}
let poll: number | undefined;
let disposed = false;
async function sync() {
  try {
    states.value = await overview();
    warning.value = "";
    if (!disposed && Object.values(states.value).some((x) => x.running))
      poll = window.setTimeout(sync, 2000);
  } catch {
    warning.value = "暂时无法读取形象进度。";
  }
}
await sync();
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(poll);
});
function destination(p: Profile) {
  return creationPath(p, states.value[p.id]);
}
function action(id: string) {
  const s = states.value[id];
  if (s?.running) return phases[s.running] || "正在制作";
  if (s?.failed) return "查看失败原因";
  if (s?.panel === "live") return "预览形象";
  if (s?.panel === "build") return "继续建模";
  return s?.selected ? "继续制作" : "制作形象";
}
function cover(id: string) {
  const s = states.value[id];
  const key = s?.modelRef || s?.selected;
  return key ? endpoint(id) + "/images/" + key : "";
}
async function discard(p: Profile) {
  if (
    confirm(
      "确定删除「" +
        (p.identity.name || "未命名伙伴") +
        "」的设定和聊天记录吗？删除后无法恢复。",
    )
  ) {
    try {
      await remove(p.id);
      items.value = await list();
      error.value = "";
    } catch {
      error.value = "删除或刷新失败，请重新加载。";
    }
  }
}
</script>
<template>
  <main class="wrap page">
    <div class="row">
      <h1>通讯录</h1>
      <div class="package-actions">
        <input
          ref="picker"
          type="file"
          hidden
          accept=".soulstage"
          @change="importCharacter"
        />
        <RouterLink class="btn" to="/characters/market"
          ><Store />从市场导入</RouterLink
        >
        <button class="btn" :disabled="importing" @click="picker?.click()">
          <Upload />{{ importing ? "正在导入…" : "导入角色包" }}
        </button>
        <RouterLink class="btn primary" to="/characters/new"
          ><Plus />认识新伙伴</RouterLink
        >
      </div>
    </div>
    <p role="status" v-if="packageNotice">{{ packageNotice }}</p>
    <p v-if="warning">{{ warning }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-else-if="!items.length" class="empty panel">
      <MessagesSquare />
      <h2>还没有遇见第一位伙伴</h2>
      <p>可以自己填写设定，也可以从市场挑选一位伙伴。</p>
      <RouterLink class="btn" to="/characters/new"
        >自己填写 <ArrowRight
      /></RouterLink>
    </div>
    <div v-else class="grid">
      <article v-for="p in items" :key="p.id">
        <RouterLink :to="destination(p)">
          <div
            class="portrait"
            :style="{ '--hue': parseInt(p.id.slice(0, 2), 16) + 110 }"
          >
            <img
              v-if="cover(p.id)"
              :src="cover(p.id)"
              :alt="p.identity.name + '的立绘'"
              loading="lazy"
            />
            <template v-else>{{
              Array.from(p.identity.name || "？")[0]
            }}</template>
          </div>
          <section>
            <h2>{{ p.identity.name || "未命名伙伴" }}</h2>
            <p>{{ p.personality.description || "正在认识中" }}</p>
            <small>{{
              states[p.id]?.confirmed
                ? "相识 " +
                  (Math.floor((Date.now() - p.created) / 86400000) + 1) +
                  " 天 · 继续聊聊"
                : states[p.id]?.version
                  ? "试听并确认声音"
                  : "草稿 · 继续创建"
            }}</small>
          </section></RouterLink
        >
        <RouterLink
          v-if="p.done && !states[p.id]?.confirmed && !warning"
          class="studio-link"
          :to="'/characters/' + p.id + '/generation'"
          >{{ action(p.id) }} <ArrowRight
        /></RouterLink>
        <button
          class="package-export"
          :disabled="!!states[p.id]?.running"
          @click="download(p)"
        >
          <Download />导出角色包
        </button>
        <button
          :disabled="!!states[p.id]?.running"
          aria-label="删除伙伴"
          class="trash"
          @click="discard(p)"
        >
          <Trash2 />
        </button>
      </article>
    </div>
  </main>
</template>
<style scoped>
.package-actions,
.package-export {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.package-export {
  margin: 6px 52px 15px 18px;
  padding: 5px 0;
  color: var(--muted);
  background: none;
  border: 0;
  cursor: pointer;
}
.package-export:hover {
  color: var(--accent);
}
.package-export svg {
  width: 15px;
  height: 15px;
}
@media (max-width: 570px) {
  .page > .row {
    flex-wrap: wrap;
    gap: 12px;
  }
}

.portrait {
  overflow: hidden;
}
.portrait img {
  width: 100%;
  height: 155px;
  object-fit: cover;
  object-position: 50% 7%;
}
.studio-link {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--accent);
  margin: 0 52px 0 18px;
  padding: 13px 0;
  border-top: 1px solid var(--line);
  font-size: 14px;
}
.studio-link:hover {
  text-decoration: underline;
}
article p {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  white-space: pre-line;
}
</style>
