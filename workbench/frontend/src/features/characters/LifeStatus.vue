<script setup lang="ts">
import { activityText } from "./dailyMotion";
import { computed } from "vue";
import type { Member } from "./community";
const props = defineProps<{
  life: NonNullable<Member["life"]>;
  due?: number;
}>();
const labels: Record<string, string> = {
  hunger: "饥饿",
  thirst: "口渴",
  fatigue: "疲劳",
  boredom: "无聊",
  loneliness: "孤独",
  socialFatigue: "社交疲劳",
  curiosity: "好奇",
  comfort: "安心感",
};
const plans = { active: "正在做", later: "想做", paused: "暂缓" };
const levels = computed(() =>
  Object.entries({ ...props.life.needs, ...props.life.feelings }).filter(
    ([key]) => labels[key],
  ),
);
const time = (n: number) =>
  n <= 0
    ? "刚刚"
    : n < 60
      ? n + " 分钟"
      : Math.floor(n / 60) + " 小时" + (n % 60 ? " " + (n % 60) + " 分钟" : "");
</script>
<template>
  <details class="life">
    <summary>生活状态</summary>
    <div v-if="life.activity" class="task">
      <b>{{ life.activity.name }}</b>　{{ activityText(life.activity) }}
      <progress
        v-if="life.activity.progress != null"
        :value="life.activity.progress"
        max="1"
      />
      <small v-if="life.activity.phase">{{ life.activity.phase }}</small>
      <small v-if="life.activity.reason">{{ life.activity.reason }}</small>
    </div>
    <p v-if="life.pausedActivity">
      {{ life.pausedActivity.name }} · 已暂停，进度已保留
    </p>
    <small v-if="due !== undefined">{{
      due < 60000
        ? "即将重新考虑"
        : "约 " + time(Math.ceil(due / 60000)) + " 后再考虑"
    }}</small>
    <p v-for="s in life.senses" :key="s">{{ s }}</p>
    <div v-for="[key, n] in levels" :key="key" class="level">
      <span>{{ labels[key] }}</span><meter
        :aria-label="labels[key]"
        :value="n"
        max="100"
      /><span>{{ n }}</span>
    </div>
    <p v-if="life.sleepingMinutes != null">
      已入睡　{{ time(life.sleepingMinutes) }}
    </p>
    <p v-if="life.lastSleepMinutes != null">
      上次睡眠时长 {{ time(life.lastSleepMinutes) }}
    </p>
    <p v-if="life.minutesSinceMeal != null">
      上次进食　{{ time(life.minutesSinceMeal)
      }}{{ life.minutesSinceMeal ? "前" : "" }}
    </p>
    <p v-if="life.minutesSinceDrink != null">
      上次喝水　{{ time(life.minutesSinceDrink)
      }}{{ life.minutesSinceDrink ? "前" : "" }}
    </p>
    <p v-for="habit in life.typicalAroundNow" :key="habit.activity">
      有 {{ habit.days }} 天在 {{ habit.around }} 左右{{ habit.activity }}
    </p>
    <details v-if="life.plans.length">
      <summary>个人打算 · {{ life.plans.length }}</summary>
      <p v-for="p in life.plans" :key="p.id">
        <small>{{ p.due ? "等着再想" : plans[p.state] }}</small>　{{ p.goal
        }}<small v-if="p.revisitMinutes">
          · {{ time(p.revisitMinutes) }}后再想</small
        >
        <span v-if="p.progress">进度　{{ p.progress }}</span>
        <span v-if="p.nextStep">下一步　{{ p.nextStep }}</span>
      </p>
    </details>
    <details v-if="life.closed?.length">
      <summary>最近结束的计划</summary>
      <p v-for="p in life.closed.slice().reverse()" :key="p.id">
        <small>{{ p.state === "done" ? "完成" : "放弃" }}</small>　{{ p.goal }}
        <span v-if="p.progress">{{ p.progress }}</span>
      </p>
    </details>
    <details v-if="life.recent.length">
      <summary>最近做过的事</summary>
      <p v-for="e in life.recent" :key="e.title + e.minutesAgo">
        <small>{{ time(e.minutesAgo) }}{{ e.minutesAgo ? "前" : "" }}</small
        >　{{ e.title }}<small v-if="e.offline"> · 离线推演</small>
      </p>
    </details>
  </details>
</template>
<style scoped>
.task {
  font-size: 13px;
  margin-top: 10px;
}
.task small {
  display: block;
  margin-top: 4px;
}
.task progress {
  display: block;
  width: 100%;
  height: 6px;
  accent-color: var(--accent);
  margin: 7px 0;
}
.life {
  background: #ffffff08;
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 10px 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
small {
  color: var(--muted);
}
p,
.level,
details details,
.life > small {
  margin: 8px 0 0;
  font-size: 13px;
}
p > span,
.life > small {
  display: block;
}
.level {
  display: grid;
  grid-template-columns: 5em minmax(40px, 1fr) 2em;
  align-items: center;
  gap: 8px;
  font-variant-numeric: tabular-nums;
}
.level span:last-child {
  text-align: right;
  color: var(--muted);
}
meter {
  width: 100%;
  height: 10px;
}
meter::-webkit-meter-bar {
  background: var(--line);
  border: 0;
}
meter::-webkit-meter-optimum-value {
  background: var(--accent);
  border-radius: 8px;
}
details details {
  border-top: 1px solid var(--line);
  padding-top: 8px;
}
</style>
