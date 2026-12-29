<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-vue-next";
const props = defineProps<{ controls: boolean }>();
const emit = defineEmits<{ time: [value: number]; done: [] }>();
const error = ref(""),
  ready = ref(false),
  playing = ref(false),
  seconds = ref(0);
const music = new Audio("/stage/moonstep.mp3");
music.preload = "none";
music.volume = 0.4;
const sound = ref(false);
function syncMusic() {
  if (!sound.value || !playing.value) {
    music.pause();
    return;
  }
  music.currentTime = seconds.value;
  void music.play().catch(() => {
    if (!music.paused || playing.value) sound.value = false;
  });
}
function toggleSound() {
  sound.value = !sound.value;
  syncMusic();
}
defineExpose({ tick });
function render() {
  emit("time", seconds.value);
}
function tick(deltaMS: number) {
  if (!playing.value) return;
  seconds.value =
    sound.value && !music.paused
      ? Math.min(16, music.currentTime)
      : Math.min(16, seconds.value + deltaMS / 1000);
  render();
  if (seconds.value >= 16) {
    pause();
    emit("done");
    return;
  }
}
function pause() {
  playing.value = false;
  music.pause();
}
function play(restart = false) {
  pause();
  if (restart || seconds.value >= 16) seconds.value = 0;
  playing.value = true;
  render();
  syncMusic();
}
function seek(e: Event) {
  seconds.value = Number((e.target as HTMLInputElement).value);
  if (sound.value) music.currentTime = seconds.value;
  render();
}
onMounted(() => {
  ready.value = true;
  if (
    !props.controls ||
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    play();
});
onBeforeUnmount(() => {
  pause();

  music.removeAttribute("src");
  music.load();
});
</script>
<template>
  <section v-if="props.controls">
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="ready" class="transport">
      <button
        :aria-label="playing ? '暂停' : '播放'"
        @click="playing ? pause() : play()"
      >
        <Pause v-if="playing" /><Play v-else />
      </button>
      <input
        type="range"
        min="0"
        max="16"
        step="0.01"
        :value="seconds"
        aria-label="舞蹈进度"
        @input="seek"
      /><small>{{ seconds.toFixed(1) }} / 16 s</small>
      <button
        :aria-label="sound ? '关闭配乐' : '开启配乐'"
        :aria-pressed="sound"
        @click="toggleSound"
      >
        <component :is="sound ? Volume2 : VolumeX" />
      </button>
      <button aria-label="重播" @click="play(true)"><RotateCcw /></button>
    </div>
  </section>
</template>
<style scoped>
.transport {
  padding: 6px 12px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
input {
  accent-color: var(--accent);
  padding: 0;
  margin: 0;
  min-width: 40px;
  flex: 1;
}
button {
  padding: 8px;
}
small {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
