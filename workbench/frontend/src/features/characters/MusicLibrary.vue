<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import {
  Music2,
  Upload,
  Play,
  Pause,
  Search,
  Volume2,
  Square,
} from "lucide-vue-next";
import { useSpeaker } from "./speaker";
const notice = ref(""),
  query = ref(""),
  picker = ref<HTMLInputElement>(),
  dragging = ref(false);
const {
  tracks,
  loadLibrary,
  current,
  run,
  on,
  paused,
  volume,
  uploading,
  add,
  uploadFiles,
} = useSpeaker(ref(0), notice);
const rows = computed(() =>
  tracks.value
    .map((track, i) => ({ ...track, i }))
    .filter((t) =>
      t.title.toLowerCase().includes(query.value.trim().toLowerCase()),
    ),
);
onMounted(loadLibrary);
function toggle(i: number) {
  notice.value = "";
  if (i === current.value && on.value)
    void run({ operation: paused.value ? "resume" : "pause" });
  else {
    current.value = i;
    void run({ operation: "play" });
  }
}
function drop(e: DragEvent) {
  dragging.value = false;
  if (e.dataTransfer) void uploadFiles(Array.from(e.dataTransfer.files));
}
</script>
<template>
  <main class="wrap page library">
    <div class="row">
      <h1>音乐库</h1>
      <button class="primary" :disabled="uploading" @click="picker?.click()">
        <Upload />{{ uploading ? "正在上传…" : "上传音乐" }}
      </button>
    </div>
    <input
      hidden
      ref="picker"
      type="file"
      accept=".mp3,.wav,.ogg,.flac,.m4a"
      multiple
      @change="add"
    />
    <button
      class="drop"
      :class="{ dragging }"
      :disabled="uploading"
      @click="picker?.click()"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="drop"
    >
      <Music2 /><strong>把喜欢的歌拖到这里，或点击选取文件</strong>
      <span>MP3、WAV、OGG、FLAC、M4A · 每首最多 48 MB</span>
    </button>
    <p>
      上传后保存在本机，所有伙伴都能点播。文件名会作为曲名，伴奏请保留“伴奏”二字。
    </p>
    <p v-if="notice" role="alert">{{ notice }}</p>
    <section class="panel">
      <div class="row tools">
        <strong>全部音乐 · {{ tracks.length }}</strong
        ><label
          ><Search /><input
            type="search"
            placeholder="搜索曲名"
            aria-label="搜索曲名"
            v-model="query"
        /></label>
      </div>
      <button
        v-for="t in rows"
        :key="t.url"
        class="track"
        :class="{ active: on && current === t.i }"
        @click="toggle(t.i)"
      >
        <component
          :is="on && !paused && current === t.i ? Pause : Play"
        /><span>{{ t.title }}</span
        ><small>{{ t.i === 0 ? "内置" : "本地" }}</small>
      </button>
      <p v-if="!rows.length">没有找到这首歌。</p>
      <div class="player" v-if="on">
        <button aria-label="停止试听" @click="run({ operation: 'stop' })">
          <Square /></button
        ><span>{{ tracks[current].title }}</span
        ><Volume2 /><input
          type="range"
          aria-label="试听音量"
          min="0"
          max="1"
          step="0.01"
          v-model.number="volume"
        />
      </div>
    </section>
  </main>
</template>
<style scoped>
.library {
  max-width: 900px;
}
input[hidden] {
  display: none;
}
h1 {
  margin: 0;
}
.drop {
  width: 100%;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
  margin: 28px 0 12px;
  padding: 36px 16px;
  background: #29283e70;
  border: 1px dashed #fcd1a869;
  border-radius: 20px;
}
.drop svg {
  color: var(--accent);
  width: 30px;
  height: 30px;
}
.drop:hover,
.dragging {
  border-color: var(--accent);
  background: #f9cfa511;
}
p,
.drop span,
small {
  font-size: 13px;
  color: var(--muted);
}
[role="alert"] {
  color: #ffafa4;
}
.panel {
  margin: 22px 0;
  padding: 20px 24px;
}
.tools {
  flex-wrap: wrap;
  gap: 12px;
  padding-bottom: 18px;
}
label,
.player {
  display: flex;
  align-items: center;
  gap: 10px;
}
label {
  max-width: 100%;
  background: #15152b;
  padding: 0 12px;
  border-radius: 12px;
}
label input {
  background: none;
  border: 0;
  min-width: 0;
  padding: 9px;
  margin: 0;
}
.track {
  display: flex;
  justify-content: flex-start;
  width: 100%;
  padding: 16px 8px;
  background: none;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  text-align: left;
}
.track span,
.player span {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.active,
.track:hover {
  color: var(--accent);
}
.player {
  margin-top: 16px;
  padding: 12px;
  border-radius: 14px;
  background: #13142a;
}
.player input {
  width: 24%;
  margin: 0;
  padding: 0;
  accent-color: var(--accent);
}
</style>
