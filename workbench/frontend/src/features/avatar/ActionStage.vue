<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from "vue";
import { actions } from "../../../../../src/modules/avatar/motion/actions.mjs";
const props = defineProps<{ action: string; guides: boolean }>();
const emit = defineEmits<{ done: []; time: [value: number] }>();
const seconds = ref(0),
  playing = ref(false);
const clip = actions.find((c) => c.id === props.action)!;
defineExpose({ tick });
function render() {
  emit("time", seconds.value);
}
function pause() {
  playing.value = false;
}
function tick(deltaMS: number) {
  if (!playing.value) return;
  seconds.value = Math.min(clip.duration, seconds.value + deltaMS / 1000);
  render();
  if (seconds.value >= clip.duration) {
    pause();
    if (!props.guides) emit("done");
    return;
  }
}
function play() {
  pause();
  if (seconds.value >= clip.duration) seconds.value = 0;
  playing.value = true;
  render();
}
function seek(t: number) {
  pause();
  seconds.value = Math.min(clip.duration, Math.max(0, t));
  render();
}
watch(
  () => props.guides,
  (show) => {
    if (show) pause();
    else if (!playing.value) play();
    render();
  },
);
onMounted(() => {
  if (props.guides) seek(clip.peak);
  else play();
});
onBeforeUnmount(pause);
</script>
<template>
  <div class="inspect" v-if="guides">
    <small
      ><span>身体骨架</span> · <span>手腕、掌心与指尖</span> ·
      <span>五官辅助线</span></small
    >
    <input
      type="range"
      aria-label="逐帧查看动作"
      min="0"
      :max="clip.duration"
      :step="1 / 30"
      :value="seconds"
      @input="seek(Number(($event.target as HTMLInputElement).value))"
    />
    <div>
      <button @click="seek(seconds - 1 / 30)">上一帧</button
      ><button @click="playing ? pause() : play()">
        {{ playing ? "暂停" : "播放" }}</button
      ><button @click="seek(seconds + 1 / 30)">下一帧</button
      ><small>{{ seconds.toFixed(2) }} s</small>
    </div>
  </div>
</template>
<style scoped>
.inspect {
  width: 100%;
  padding: 6px 14px 14px;
  text-align: center;
}
.inspect input {
  padding: 0;
  margin: 10px 0;
  accent-color: var(--accent);
}
.inspect div {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}
.inspect button {
  padding: 6px 10px;
  font-size: 13px;
}
.inspect span:first-child {
  color: #46f1dd;
}
.inspect span:nth-child(2) {
  color: #ffcf62;
}
.inspect span:last-child {
  color: #ff98ca;
}
</style>
