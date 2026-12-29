<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowRight, AudioLines, RefreshCw, ArrowLeft } from "lucide-vue-next";
import { stage, modelPath, endpoint } from "../avatar/api";
import LiveStage from "../avatar/LiveStage.vue";
import { read } from "./data";
const id = String(useRoute().params.id),
  router = useRouter(),
  base = endpoint(id) + "/voice";
const name = ref(""),
  avatar = ref(""),
  faceGuide = ref(""),
  audio = ref(""),
  token = ref(""),
  heard = ref(false),
  busy = ref(""),
  error = ref(""),
  configured = ref(true);
let disposed = false,
  timer: number | undefined;
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(timer);
  if (audio.value) URL.revokeObjectURL(audio.value);
});
async function request(action = "", method = "GET", version = "") {
  const response = await fetch(base + action, {
    method,
    headers: version ? { "If-Match": version } : {},
  });
  if (!response.ok)
    throw Error((await response.json()).error || "暂时无法读取试听。");
  return response;
}
async function loadAudio(version: string) {
  const blob = await (await request("/audio", "GET", version)).blob();
  if (disposed) return;
  if (audio.value) URL.revokeObjectURL(audio.value);
  audio.value = URL.createObjectURL(blob);
  token.value = version;
  heard.value = false;
}
async function run(action = "") {
  if (busy.value || disposed) return;
  busy.value = action || "load";
  error.value = "";
  try {
    if (action === "text") {
      await request("/text", "POST");
      if (!disposed) await router.replace("/characters/" + id + "/chat");
      return;
    }
    if (action === "confirm") {
      await request("/confirm", "POST", token.value);
      if (!disposed) await router.replace("/characters/" + id + "/chat");
      return;
    }
    if (!action) {
      const data = await (await request()).json();
      if (disposed) return;
      if (data.confirmed) {
        await router.replace("/characters/" + id + "/chat");
        return;
      }
      if (data.running) {
        timer = window.setTimeout(() => run(), 1500);
        return;
      }
      configured.value = data.configured;
      if (!data.configured || (data.autoPreview === false && !data.token))
        return;
      if (data.token) {
        await loadAudio(data.token);
        return;
      }
    }
    busy.value = "preview";
    const result = await (
      await request("/preview", "POST", token.value)
    ).json();
    if (!disposed) await loadAudio(result.token);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = "";
  }
}
onMounted(async () => {
  try {
    const [p, s] = await Promise.all([read(id), stage(id)]);
    if (disposed) return;
    name.value = p?.identity.name || "";
    if (s.model) avatar.value = modelPath(id, s.model);
    if (s.model?.face)
      faceGuide.value =
        endpoint(id) + "/models/" + s.model.version + "/face.png";
    await run();
  } catch {
    error.value = "无法读取角色，请刷新重试。";
  }
});
</script>
<template>
  <main class="wrap page">
    <RouterLink class="back" to="/characters"><ArrowLeft />通讯录</RouterLink>
    <section class="voice-setup panel">
      <div class="portrait"><LiveStage v-if="avatar" :url="avatar" /></div>
      <div class="review">
        <a
          v-if="faceGuide"
          :href="faceGuide"
          target="_blank"
          rel="noopener"
          class="back"
          >查看五官辅助线与闭眼对照 ↗</a
        >
        <small><AudioLines />{{ name }}的声音</small>
        <h1>{{ configured ? "听听我的声音吧" : "准备好聊天了吗？" }}</h1>
        <template v-if="!configured">
          <p>可以直接用文字聊天，也可以先配置配音模型。</p>
          <RouterLink class="btn primary" to="/settings/llm/soul/speech"
            >去配置配音模型 <ArrowRight
          /></RouterLink>
          <button class="btn" @click="run()">重新检查</button>
          <button class="btn" :disabled="!!busy" @click="run('text')">
            确认角色，仅用文字聊天
          </button>
          <small>确认后不再进入音色创建流程。</small>
          <p v-if="error" role="alert">{{ error }}</p>
        </template>
        <template v-else>
          <p>喜欢这个声音的话，以后就用它和你聊天。</p>
          <audio
            v-if="audio"
            :key="audio"
            :src="audio"
            controls
            preload="auto"
            @ended="heard = true"
            @error="error = '试听无法播放，请重新生成。'"
          />
          <p v-if="busy === 'preview'" role="status">在准备新的试听…</p>
          <p v-if="error" role="alert">{{ error }}</p>
          <div class="buttons">
            <button class="btn" :disabled="!!busy" @click="run('text')">
              仅用文字确认
            </button>
            <button class="btn" :disabled="!!busy" @click="run('preview')">
              <RefreshCw />{{ audio ? "换一个声音" : "生成试听" }}
            </button>
            <button
              class="btn primary"
              :disabled="!!busy || !heard"
              @click="run('confirm')"
            >
              确认并开始聊天 <ArrowRight />
            </button>
          </div>
          <p class="hint">
            听完后可以确认。确认后，设定、形象和音色将锁定。工作台会在后台准备睡姿和转身原画，可能产生生图和视觉检视费用。重新生成试听可能产生费用。
          </p>
        </template>
      </div>
    </section>
  </main>
</template>
<style scoped>
.back,
small,
.buttons {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.back {
  margin-bottom: 20px;
  width: fit-content;
}
.voice-setup {
  display: grid;
  grid-template-columns: 45% 1fr;
  align-items: center;
  gap: 4%;
  padding: clamp(20px, 4vw, 56px);
}
.portrait {
  min-width: 0;
  pointer-events: none;
}
.portrait :deep(.viewer canvas) {
  max-height: 60vh;
  width: 100%;
  object-fit: contain;
}
.review {
  min-width: 0;
}
small {
  color: var(--accent);
}
h1 {
  font-size: clamp(24px, 3vw, 38px);
  margin: 20px 0;
}
p {
  line-height: 1.8;
  color: var(--muted);
}
audio {
  width: 100%;
  margin: 18px 0;
  color-scheme: dark;
}
.buttons {
  margin: 18px 0;
}
.hint {
  font-size: 13px;
}
[role="alert"] {
  color: #ffafa4;
}
@media (max-width: 740px) {
  .voice-setup {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .portrait :deep(.viewer canvas) {
    max-height: 32vh;
  }
}
</style>
