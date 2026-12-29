<script setup lang="ts">
import { computed, watch, ref } from "vue";
import { Sparkles, Globe2, Music2, AudioLines, Clock3 } from "lucide-vue-next";
import type { Progress } from "./progress";
const props = defineProps<{ progress: Progress; showMood: boolean }>();
const phrases: Record<string, string[]> = {
  calendar: ["翻翻日历…", "今天是…"],
  repair_avatar: ["让我检查一下…", "试着动一动…"],
  recall: ["让我想想…", "好像记得…"],
  interact: ["让我准备一下…", "快好啦…"],
  notebook: ["记下来…", "看一下时间"],
  walk_to: ["走吧～", "看一眼窗外"],
  travel: ["想去走走…", "去哪里好呢"],
  weather: ["看看天色…"],
  effect: ["要是有点光…"],
  watch_video: ["我看看这段…", "等我看清楚…"],
  look: ["让我看看", "凑近点瞧瞧"],
  listen: ["听听看", "嗯…"],
  change_outfit: ["今天穿什么呢"],
  generate_action: ["我想试试看"],
  thinking: [
    "嗯…",
    "我想想啊",
    "唔，怎么说呢",
    "等等哦",
    "欸？",
    "嗯哼…",
    "让我捋一捋",
    "有点意思…",
    "唔…",
    "从哪儿说起呢",
  ],
  search_web: ["我查一下", "看看还有什么线索", "再核对一下"],
  current_time: ["看看时间"],
  speaker: ["调一下音箱"],
  request_track: ["翻翻曲库", "找找这首歌"],
  sing: ["哼～", "找找调子", "再哼一遍"],
  compose: ["想一段旋律", "配点什么音色呢", "再听听看"],
  speak: [
    "对了…",
    "还有一句",
    "嗯哼～",
    "我跟你说呀",
    "唔…",
    "啊，还有…",
    "等一下哦",
  ],
  pose: ["欸？", "这样呢…", "嘿嘿～"],
  act: ["看我～", "嗯？", "这样呀…"],
  express: ["诶嘿…", "唔…", "嗯哼～"],
};
const icon = computed(
  () =>
    ({
      search_web: Globe2,
      current_time: Clock3,
      speaker: Music2,
      request_track: Music2,
      sing: Music2,
      compose: Music2,
      speak: AudioLines,
    })[props.progress.phase] ?? Sparkles,
);
const seed = Math.random();
const slides = computed(() => {
  const mood = props.showMood ? props.progress.mood?.trim() : "";
  const pages = mood ? Array.from(mood) : [],
    lines: string[] = [];
  while (pages.length) lines.push(pages.splice(0, 16).join(""));
  const bubble = props.progress.bubble?.trim();
  const pool = phrases[props.progress.phase] ?? phrases.thinking;
  const start = Math.floor(seed * pool.length);
  const extra = [...pool.slice(start), ...pool.slice(0, start)];
  if (bubble) lines.push(bubble);
  return lines.length ? [...new Set(lines)] : extra;
});
const step = ref(0);
watch(
  slides,
  (_, __, cleanup) => {
    step.value = 0;
    if (slides.value.length === 1) return;
    const id = window.setInterval(
      () => (step.value = (step.value + 1) % slides.value.length),
      2650,
    );
    cleanup(() => window.clearInterval(id));
  },
  { immediate: true },
);
</script>
<template>
  <div class="cloud-anchor" role="status" aria-label="正在回应">
    <div class="cloud">
      <component :is="icon" class="mark" aria-hidden="true" />
      <Transition name="word" mode="out-in"
        ><span :key="slides[step]" dir="auto">{{
          slides[step]
        }}</span></Transition
      >
      <div class="dots" aria-hidden="true"><i /><i /><i /></div>
    </div>
  </div>
</template>
<style scoped>
.cloud-anchor {
  position: absolute;
  pointer-events: none;
  z-index: 1;
  --room: min(13cqh, 16cqw);
  left: calc(50% + var(--room));
  top: max(40px, calc(50% - min(41cqh, 51cqw)));
  width: calc(48% - var(--room));
  max-width: 220px;
  animation: appear 0.26s ease-out both;
}
.cloud {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: fit-content;
  max-width: 100%;
  min-width: min(108px, 100%);
  min-height: 48px;
  padding: 12px 18px;
  border-radius: 32px 35px 30px 28px;
  background: linear-gradient(130deg, #fff7ea, #f6eafa);
  color: #3c3352;
  box-shadow:
    0 7px 24px #100d3238,
    inset 0 1px 0 white;
  animation: float 3.4s ease-in-out infinite;
}
.cloud::before,
.cloud::after {
  content: "";
  position: absolute;
  border-radius: 50%;
  z-index: -1;
}
.cloud::before {
  width: 34px;
  height: 24px;
  left: 21%;
  top: -7px;
  background: #fff5ed;
  box-shadow: 25px 3px 0 -2px #fcf2f3;
}
.cloud::after {
  width: 12px;
  height: 11px;
  bottom: -10px;
  left: 8px;
  background: #fdf0ef;
  box-shadow: -12px 10px 0 -2px #fff4e9e0;
}
.mark {
  flex: none;
  color: #a56a42;
  width: 16px;
  height: 16px;
}
span {
  font-size: 14px;
  font-weight: 550;
  line-height: 1.55;
  overflow-wrap: anywhere;
  min-width: 0;
}
.dots {
  display: flex;
  gap: 3px;
  align-items: center;
  flex: none;
}
i {
  width: 4px;
  height: 4px;
  background: #816593;
  border-radius: 50%;
  animation: bob 1.3s infinite;
}
i:nth-child(2) {
  animation-delay: 0.14s;
}
i:nth-child(3) {
  animation-delay: 0.28s;
}
.word-enter-active,
.word-leave-active {
  transition:
    opacity 0.16s,
    transform 0.16s;
}
.word-enter-from {
  opacity: 0;
  transform: translateY(3px);
}
.word-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}
@keyframes bob {
  0%,
  60%,
  100% {
    opacity: 0.45;
    transform: translateY(0);
  }
  30% {
    opacity: 1;
    transform: translateY(-3px);
  }
}
@keyframes appear {
  from {
    opacity: 0;
    transform: translate(-4px, 5px) scale(0.94);
  }
}
@keyframes float {
  50% {
    transform: translateY(-4px);
  }
}
@container (max-width:570px) {
  .cloud {
    gap: 5px;
    padding: 10px 11px;
    min-height: 38px;
  }
  span {
    font-size: 12px;
  }
  .mark {
    display: none;
  }
  .cloud-anchor {
    top: max(14px, calc(50% - min(43cqh, 54cqw)));
  }
}
@media (prefers-reduced-motion: reduce) {
  .cloud-anchor,
  .cloud,
  i {
    animation: none;
  }
  .word-enter-active,
  .word-leave-active {
    transition: none;
  }
}
</style>
