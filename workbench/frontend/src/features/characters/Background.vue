<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { Paperclip, FileText, X } from "lucide-vue-next";
const props = defineProps<{ name: string; documents?: boolean }>();
const value = defineModel<string>({ required: true });
const emit = defineEmits<{ working: [value: boolean] }>();
const file = ref<File>(),
  picker = ref<HTMLInputElement>(),
  working = ref(false),
  error = ref(""),
  status = ref("");
let controller: AbortController | undefined;
onUnmounted(() => controller?.abort());
function choose() {
  const f = picker.value?.files?.[0];
  if (!f) return;
  picker.value!.value = "";
  error.value = "";
  status.value = "";
  file.value = undefined;
  if (
    !/\.(txt|docx?|pdf)$/i.test(f.name) ||
    !f.size ||
    f.size > 10 * 1024 * 1024
  ) {
    error.value = "请选择不超过 10 MB 的非空 TXT、Word 或 PDF。";
    return;
  }
  file.value = f;
}
async function summarize() {
  if (!file.value || working.value) return;
  working.value = true;
  emit("working", true);
  error.value = "";
  status.value = "";
  controller = new AbortController();
  try {
    const ext = file.value.name.split(".").pop()!.toLowerCase();
    const res = await fetch("/api/documents/summary/" + ext, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Character-Name": encodeURIComponent(props.name),
      },
      body: file.value,
      signal: controller.signal,
    });
    const data = await res.json();
    if (!res.ok) {
      error.value = data.error || "整理失败，请重试。";
      return;
    }
    const next = [value.value.trim(), data.summary]
      .filter(Boolean)
      .join("\n\n");
    if (next.length > 6000) {
      error.value = "合并后超过 6000 字，请先精简已有文字。";
      return;
    }
    value.value = next;
    file.value = undefined;
    status.value = "摘要已放进上面的文字框，你可以直接修改。";
  } catch {
    if (!controller.signal.aborted) error.value = "连接中断，请再试一次。";
  } finally {
    working.value = false;
    emit("working", false);
  }
}
</script>
<template>
  <div class="history-input">
    <textarea
      v-model="value"
      :readonly="working"
      maxlength="6000"
      aria-label="过去的经历"
      rows="6"
      placeholder="可以讲讲我小时候的事，或者我们第一次见面的那天。"
    ></textarea>
    <div class="row">
      <input
        type="file"
        hidden
        ref="picker"
        accept=".txt,.doc,.docx,.pdf"
        @change="choose"
      />
      <button
        v-if="documents !== false"
        type="button"
        @click="picker?.click()"
        :disabled="working"
      >
        <Paperclip />选择文件
      </button>
      <small>{{ value.length }} / 6000</small>
    </div>
    <p v-if="documents === false">
      可以直接填写经历。要整理文档，请启用天理的管理模型。
    </p>
    <p v-else-if="!file">TXT、Word、PDF，单个文件不超过 10 MB。</p>
    <div class="row attachment" v-else>
      <FileText /><span>{{ file.name }}</span>
      <button
        type="button"
        v-if="!working"
        aria-label="移除文件"
        @click="
          file = undefined;
          error = '';
        "
      >
        <X />
      </button>
      <button type="button" v-if="!working" @click="summarize">
        整理成摘要
      </button>
      <button type="button" v-else @click="controller?.abort()">
        取消整理
      </button>
    </div>
    <p v-if="file">
      点击整理后，文档正文和名字将发送给「管理」模型。原文件不保存。
    </p>
    <p v-if="working" role="status">正在读这份资料…</p>
    <p v-if="error" role="alert">
      {{ error }}
      <RouterLink to="/settings/llm/management/general" target="_blank"
        >管理配置</RouterLink
      >
    </p>
    <p v-if="status" role="status">{{ status }}</p>
  </div>
</template>
<style scoped>
.history-input {
  width: 100%;
  text-align: left;
}
textarea {
  display: block;
  width: 100%;
  font: inherit;
  font-size: 16px;
  line-height: 1.75;
  resize: vertical;
  background: #121427;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 15px;
  margin-bottom: 12px;
}
p {
  margin-top: 10px;
  font-size: 13px;
}
a {
  color: var(--accent);
  text-decoration: underline;
}
.attachment {
  margin-top: 12px;
  flex-wrap: wrap;
}
.attachment span {
  flex: 1;
  min-width: 70px;
  overflow-wrap: anywhere;
}
button {
  padding: 8px 12px;
}
</style>
