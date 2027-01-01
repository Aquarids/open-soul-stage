<script setup lang="ts">
import { ref, computed, onBeforeUnmount, watch, onMounted } from "vue";
import { Mic, Square, ChevronUp, AudioLines } from "lucide-vue-next";
import { captureVoice, speechSegments, transcribe } from "./microphone";
const props = defineProps<{
  disabled: boolean;
  playback: boolean;
  limit: number;
  live?: boolean;
  submit: (text: string) => boolean | Promise<boolean>;
}>();
const emit = defineEmits<{ draft: [text: string]; unlock: [] }>();
const root = ref<HTMLElement>(),
  menu = ref(false),
  mode = ref<"hold" | "free">(),
  listening = ref(false),
  speaking = ref(false),
  processing = ref(0),
  error = ref("");
let capture: AbortController | undefined,
  requests = new AbortController(),
  segments: ReturnType<typeof speechSegments> | undefined;
let line = Promise.resolve(),
  timer = 0,
  holding: number | undefined,
  mutedUntil = 0;
const status = computed(() => {
  if (error.value) return error.value;
  if (mode.value && !listening.value) return "正在打开麦克风…";
  if (mode.value === "hold") return "松开发送 · Esc 取消";
  if (mode.value === "free")
    return props.playback
      ? "自由麦 · 配音中暂停收音"
      : speaking.value
        ? "自由麦 · 正在听"
        : processing.value
          ? "自由麦 · 识别中"
          : "自由麦已开 · 点击停止";
  return processing.value ? "语音识别中…" : "";
});
function showError(message: string) {
  error.value = message;
  clearTimeout(timer);
  timer = window.setTimeout(() => (error.value = ""), 4600);
}
function release() {
  capture?.abort();
  capture = undefined;
  segments = undefined;
  holding = undefined;
  mode.value = undefined;
  speaking.value = listening.value = false;
}
function cancel() {
  release();
  menu.value = false;
  requests.abort();
  requests = new AbortController();
  processing.value = 0;
  line = Promise.resolve();
}
function queue(audio: Blob) {
  const signal = requests.signal;
  const automatic = mode.value === "free";
  if (processing.value >= 4) {
    release();
    showError("识别速度跟不上，已暂停收音，请稍后再说。");
    return;
  }
  processing.value++;
  line = line.then(async () => {
    if (signal.aborted) return;
    try {
      const value = await transcribe(audio, signal);
      if (signal.aborted) return;
      if (!value) {
        if (!automatic) showError("没听清，请再说一次。");
        return;
      }
      if (
        value.length > props.limit ||
        props.disabled ||
        !(await props.submit(value))
      ) {
        if (signal.aborted) return;
        release();
        emit("draft", value);
        showError("语音已放进输入框，请检查后发送。");
      }
    } catch (e) {
      if (!signal.aborted) {
        release();
        showError(e instanceof Error ? e.message : "语音识别失败");
      }
    } finally {
      if (!signal.aborted) processing.value--;
    }
  });
}
async function start(kind: "hold" | "free") {
  if (props.disabled || mode.value) return;
  menu.value = false;
  error.value = "";
  mode.value = kind;
  emit("unlock");
  const controller = (capture = new AbortController());
  const detector = (segments = speechSegments(kind === "free", queue));
  try {
    await captureVoice(
      controller.signal,
      (frame) => {
        if (
          kind === "free" &&
          (props.playback || performance.now() < mutedUntil)
        )
          return;
        speaking.value = detector.add(frame);
      },
      () => {
        if (!controller.signal.aborted) {
          release();
          showError("麦克风已断开。");
        }
      },
    );
    if (!controller.signal.aborted) listening.value = true;
  } catch (e) {
    if (controller.signal.aborted) return;
    release();
    showError(e instanceof Error ? e.message : "无法打开麦克风。");
  }
}
function down(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || mode.value) return;
  holding = event.pointerId;
  (event.currentTarget as HTMLElement).setPointerCapture(holding);
  void start("hold");
}
function finish() {
  if (mode.value !== "hold") return;
  if (!listening.value) showError("请按住，等麦克风打开后说话。");
  else if (!segments?.flush()) showError("没听清，请再说一次。");
  release();
}
function end(event: PointerEvent) {
  if (event.pointerId === holding) finish();
}
function interrupt(event: PointerEvent) {
  if (event.pointerId === holding) release();
}
function keyboard(event: KeyboardEvent) {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (event.repeat) return;
  if (mode.value === "free") cancel();
  else void start("hold");
}
function outside(e: Event) {
  if (!root.value?.contains(e.target as Node)) menu.value = false;
}
function escape(e: KeyboardEvent) {
  if (e.key === "Escape") cancel();
}
function visibility() {
  if (document.hidden) cancel();
}
watch(
  () => props.disabled,
  (v) => {
    if (v) cancel();
  },
);
watch(
  () => props.playback,
  (playing) => {
    if (mode.value !== "free") return;
    if (playing) {
      segments?.flush();
      speaking.value = false;
    } else mutedUntil = performance.now() + 320;
  },
);
const listeners = new AbortController();
onMounted(() => {
  const { signal } = listeners;
  document.addEventListener("pointerdown", outside, { signal });
  document.addEventListener("keydown", escape, { signal });
  document.addEventListener("visibilitychange", visibility, { signal });
  window.addEventListener("pagehide", cancel, { signal });
  window.addEventListener(
    "blur",
    () => {
      if (mode.value === "hold") release();
    },
    { signal },
  );
});
onBeforeUnmount(() => {
  listeners.abort();
  cancel();
  clearTimeout(timer);
});
defineExpose({ cancel });
</script>
<template>
  <span ref="root" class="voice-input" :class="{ recording: mode, speaking }">
    <button
      type="button"
      class="talk"
      :disabled="disabled"
      :aria-label="mode === 'free' ? '关闭自由麦' : '按住说话，松开发送'"
      :title="mode === 'free' ? '关闭自由麦' : '按住说话，松开发送'"
      @pointerdown="down"
      @pointerup="end"
      @pointercancel="interrupt"
      @lostpointercapture="interrupt"
      @contextmenu.prevent
      @keydown="keyboard"
      @keyup.space.prevent="finish"
      @keyup.enter.prevent="finish"
      @blur="mode === 'hold' && release()"
      @click="mode === 'free' && cancel()"
    >
      <Square v-if="mode === 'free'" :size="15" fill="currentColor" /><Mic
        v-else
      />
    </button>
    <button
      type="button"
      class="choose"
      :disabled="disabled || mode === 'hold'"
      aria-label="语音输入选项"
      title="自由麦设置"
      :aria-expanded="menu"
      @click="menu = !menu"
    >
      <ChevronUp />
    </button>
    <span v-if="menu" class="popup">
      <button type="button" @click="mode === 'free' ? cancel() : start('free')">
        <AudioLines />{{ mode === "free" ? "关闭自由麦" : "开启自由麦" }}
      </button>
      <span
        >按住话筒，松开发送。自由麦在停顿后自动发送。录音由角色听觉模型转写，可能产生费用。{{
          live ? "直播间只公开转写文字。" : ""
        }}</span
      >
    </span>
    <span v-else-if="status" class="tip" role="status">{{ status }}</span>
  </span>
</template>
<style scoped>
.voice-input {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 0;
  color: #ffd4a7;
}
.voice-input button {
  margin: 0;
  min-width: 0;
  height: 35px;
  background: none;
  border: none;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: inherit;
  user-select: none;
  -webkit-touch-callout: none;
}
.talk {
  touch-action: none;
  width: 33px;
  border-radius: 50%;
}
.recording .talk {
  background: #773e4f;
  color: #ffddd8;
}
.recording.speaking .talk {
  background: #b14358;
  color: white;
}
.choose {
  width: 20px;
}
.choose svg {
  width: 14px;
}
.voice-input button:hover {
  background: #ffffff14;
}
.popup,
.tip {
  position: absolute;
  z-index: 8;
  bottom: calc(100% + 13px);
  right: -30px;
  width: max-content;
  max-width: min(260px, 70vw);
  padding: 10px 14px;
  background: #1b1c32f7;
  border-radius: 14px;
  border: 1px solid #ffffff2b;
  box-shadow: 0 5px 22px #0003;
  font: 13px/1.6 system-ui;
  color: #fff1df;
  white-space: normal;
  overflow-wrap: anywhere;
}
.popup {
  display: grid;
  gap: 5px;
}
.popup button {
  justify-content: flex-start;
  color: var(--accent);
  font-size: 15px;
}
.popup span {
  color: var(--muted);
}
.tip {
  pointer-events: none;
}
</style>
