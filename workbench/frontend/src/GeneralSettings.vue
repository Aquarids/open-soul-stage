<script setup lang="ts">
import { ref } from "vue";
import { Check, RotateCcw } from "lucide-vue-next";
type Field = {
  unit: string;
  hint: string;
  label: string;
  min: number;
  max: number;
  initial: number;
};
type Data = { fields: Record<string, Field>; values: Record<string, number> };
const data = ref<Data>(),
  busy = ref(false),
  error = ref(""),
  notice = ref("");
async function sync(save = false) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  notice.value = "";
  try {
    const response = await fetch(
      "/api/settings/general",
      save
        ? {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data.value?.values),
          }
        : { signal: AbortSignal.timeout(12000) },
    );
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "无法读取通用设置。");
    data.value = result;
    if (save) notice.value = "已保存。";
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
await sync();
</script>
<template>
  <form class="panel" @submit.prevent="sync(true)">
    <h2>对话与待机</h2>
    <template v-if="data">
      <fieldset :disabled="busy">
        <div class="setting" v-for="(field, key) in data.fields" :key="key">
          <h2 v-if="key === 'bondLimit'">关系与好感</h2>
          <h2 v-if="key === 'historyLimit'">记忆与睡眠</h2>
          <h2 v-if="key === 'sceneLayerLimit'">场景生成</h2>
          <h2 v-if="key === 'avatarRepairLimit'">角色生成</h2>
          <label :for="key">{{ field.label }}</label>
          <div class="row">
            <select
              v-if="key === 'memoryModel' || key === 'offlineModel'"
              :id="key"
              v-model.number="data.values[key]"
              @change="
                notice = '';
                error = '';
              "
            >
              <option :value="1">
                {{ key === "offlineModel" ? "灵魂模型推演" : "灵魂模型整理" }}
              </option>
              <option :value="0">
                {{ key === "offlineModel" ? "本地推演" : "仅本地摘录" }}
              </option>
            </select>
            <input
              v-else
              :id="key"
              type="number"
              required
              step="1"
              :min="field.min"
              :max="field.max"
              v-model.number="data.values[key]"
              @input="
                notice = '';
                error = '';
              "
            />
            <button
              type="button"
              @click="
                data.values[key] = field.initial;
                notice = '';
                error = '';
              "
            >
              <RotateCcw />恢复默认
            </button>
          </div>
          <small v-if="key === 'memoryModel'"
            >在线与离线推演中的每次入睡都会整理新经历。开启后按批调用灵魂模型，随后反思人格和关系，失败自动续跑，可能产生费用。关闭后仅在本机摘录。</small
          >
          <small v-else
            >{{ field.min }} 至 {{ field.max }} {{ field.unit }}，默认
            {{ field.initial }} {{ field.unit }}。{{ field.hint }}</small
          >
        </div>
        <p>
          首次建模不计入次数。定位有误时会重新识别，遇到遮挡时会调整立绘再建模。每轮可能产生视觉检查或生图费用。
        </p>
        <p>
          达到上限后暂停。你可以直接重试，也可以告诉我们想改哪里，再从头计数。
        </p>
      </fieldset>
      <div class="actions">
        <button class="primary" type="submit" :disabled="busy">
          <Check />{{ busy ? "正在保存…" : "保存设置" }}
        </button>
      </div>
    </template>
    <button v-else type="button" @click="sync()">重新读取</button>
    <p role="alert" v-if="error">{{ error }}</p>
    <p role="status" v-if="notice">{{ notice }}</p>
  </form>
</template>
<style scoped>
.panel {
  margin: 0;
}
fieldset {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  margin: 20px 0 24px;
}
fieldset p {
  margin: 0;
  line-height: 1.75;
  color: var(--muted);
}
.row {
  display: flex;
  flex-wrap: wrap;
}
input {
  width: 100px;
  margin: 0;
}
.row {
  justify-content: flex-start;
  margin: 10px 0;
}
.actions {
  display: flex;
  width: 100%;
  margin: 0;
  justify-content: flex-end;
  border-top: 1px solid var(--line);
  padding-top: 16px;
}
[role="status"] {
  color: var(--accent);
}
.setting {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  align-items: center;
  gap: 6px 24px;
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}
.setting h2 {
  grid-column: 1/-1;
  padding: 12px 0;
}
.setting small {
  grid-column: 1;
  line-height: 1.65;
}
.setting > .row {
  grid-column: 2;
  grid-row: span 2;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  margin: 0;
  gap: 10px;
}
.setting > .row > * {
  margin: 0;
  min-width: 0;
  width: 100%;
  height: 42px;
}
.setting > .row button {
  font-size: 13px;
  padding: 8px 12px;
}
@media (max-width: 760px) {
  .setting {
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .setting > .row {
    grid-column: 1;
    grid-row: auto;
  }
}
</style>
