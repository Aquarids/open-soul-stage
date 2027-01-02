<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { CircleDot, Square, LoaderCircle } from "lucide-vue-next";
import {
  prepareVideo,
  recordVideo,
  sceneVideo,
  videoFormat,
  type VideoFrameSink,
} from "./videoRecording";

const props = defineProps<{
  label: string;
  audio: () => MediaStream;
  canvas?: HTMLCanvasElement;
  subtitle?: string;
  disabled?: boolean;
  menu?: boolean;
}>();
const frame = defineModel<VideoFrameSink>("frame");
const phase = ref<"idle" | "starting" | "recording" | "saving">("idle");
const active = computed(() => phase.value === "recording");
const busy = computed(
  () => phase.value === "starting" || phase.value === "saving",
);
const elapsed = ref(0);
const duration = computed(() => {
  const s = elapsed.value;
  const parts = [Math.floor(s / 60) % 60, s % 60];
  if (s >= 3600) parts.unshift(Math.floor(s / 3600));
  return parts.map((n) => String(n).padStart(2, "0")).join(":");
});
const notice = ref("");
const failure = ref(false);
let timer = 0,
  toast = 0,
  disposed = false;
let capture: Awaited<ReturnType<typeof recordVideo>> | undefined;
let finished: Promise<void> | undefined;

function notify(text: string, failed = false) {
  clearTimeout(toast);
  notice.value = text;
  failure.value = failed;
  toast = window.setTimeout(() => (notice.value = ""), failed ? 7000 : 4200);
}

function protect(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = true;
}
function stop() {
  if (active.value) {
    phase.value = "saving";
    frame.value = undefined;
    capture?.stop();
  }
  return finished;
}
function scene() {
  return new Promise<HTMLCanvasElement>((resolve, reject) => {
    const timeout = window.setTimeout(
      () => reject(Error("场景还没准备好，请稍后再录。")),
      15000,
    );
    frame.value = sceneVideo(
      () => props.subtitle ?? "",
      (canvas) => {
        clearTimeout(timeout);
        resolve(canvas);
      },
      () => {
        clearTimeout(timeout);
        if (active.value) {
          notify("画面中断，正在保存已录制的部分。", true);
          void stop();
        } else reject(Error("无法读取当前场景，请稍后再录。"));
      },
    );
  });
}
async function start() {
  notice.value = "";
  failure.value = false;
  phase.value = "starting";
  try {
    const sound = props.audio();
    const target = await prepareVideo(props.label);
    if (disposed) return;
    const canvas = props.canvas ?? (await scene());
    if (disposed) return;
    capture = await recordVideo(canvas, sound, target);
    if (disposed) {
      capture.stop();
      await capture.done;
      return;
    }
    phase.value = "recording";
    window.addEventListener("beforeunload", protect);
    const start = performance.now();
    elapsed.value = 0;
    timer = window.setInterval(
      () => (elapsed.value = Math.floor((performance.now() - start) / 1000)),
      250,
    );
    await capture.done;
    if (!disposed)
      notify(
        (target.file ? "已保存 " : "已开始下载 ") +
          target.filename +
          (failure.value ? "（录制提前结束）" : ""),
        failure.value,
      );
  } catch (error) {
    if (
      !disposed &&
      !(error instanceof DOMException && error.name === "AbortError")
    )
      notify(
        error instanceof Error && !(error instanceof DOMException)
          ? error.message
          : "无法录制或保存视频，请检查文件权限和磁盘空间。",
        true,
      );
  } finally {
    frame.value = undefined;
    clearInterval(timer);
    window.removeEventListener("beforeunload", protect);
    capture = undefined;
    phase.value = "idle";
    finished = undefined;
  }
}
function toggle() {
  if (active.value) void stop();
  else if (!busy.value && !props.disabled) finished = start();
}
async function leave() {
  if (phase.value !== "starting") await stop();
}
onBeforeRouteLeave(leave);
onBeforeRouteUpdate(leave);
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(toast);
  void stop();
});
watch(
  () => props.canvas,
  (current, previous) => {
    if (previous && current !== previous) void stop();
  },
);
defineExpose({ toggle, active, busy, stop });
</script>

<template>
  <button
    v-if="!menu || phase !== 'idle'"
    class="record-video"
    :class="{ capturing: active, floating: menu }"
    type="button"
    :aria-label="active ? '停止录制并保存' : '开始录制'"
    :aria-pressed="active"
    :disabled="busy || (!active && disabled)"
    :title="
      active
        ? '停止录制并保存'
        : videoFormat
          ? '录制当前画面、字幕和角色配音，不录麦克风'
          : '当前环境不支持录制视频'
    "
    @click="toggle"
  >
    <LoaderCircle v-if="busy" class="spinner" :size="16" />
    <Square v-else-if="active" class="mark" :size="13" fill="currentColor" />
    <CircleDot v-else class="mark" :size="17" />
    {{
      active
        ? "停止录制"
        : phase === "starting"
          ? "准备录制…"
          : phase === "saving"
            ? "正在保存…"
            : "开始录制"
    }}
    <span v-if="active">{{ duration }}</span>
  </button>
  <Teleport to="body">
    <div
      v-if="notice"
      :role="failure ? 'alert' : 'status'"
      class="record-notice"
      :class="{ failure }"
    >
      {{ notice }}
    </div>
  </Teleport>
</template>
<style scoped>
.record-video {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  pointer-events: auto;
  border: 1px solid var(--line);
  padding: 9px 13px;
  color: inherit;
  background: #191b30ed;
  border-radius: 14px;
  white-space: nowrap;
  font: inherit;
}
.mark {
  color: #ff9189;
}
.record-video.capturing {
  color: #ffdbd5;
  border-color: #ee837880;
  background: #411e2df2;
}
.record-video span {
  font-variant-numeric: tabular-nums;
}
.floating {
  position: absolute;
  top: 80px;
  left: 18px;
  z-index: 8;
}
.record-notice {
  position: fixed;
  z-index: 1000;
  bottom: 30px;
  left: 50%;
  transform: translateX(-50%);
  border: 1px solid var(--line);
  background: #17192efa;
  color: #fff1df;
  padding: 10px 18px;
  border-radius: 14px;
  box-shadow: 0 8px 24px #0003;
  overflow-wrap: anywhere;
  max-width: 92vw;
  pointer-events: none;
}
.failure {
  color: #ffb8b2;
}
.spinner {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
