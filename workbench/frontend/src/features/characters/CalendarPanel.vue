<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from "vue";
import { CalendarDays, Trash2 } from "lucide-vue-next";
type Entry = { label: string; md: string; kind: string; role?: boolean };
type Day = {
  date: string;
  weekday: string;
  lunar: string;
  term: string | null;
  festivals: string[];
  special: Entry[];
  dates: Entry[];
  userBirthdayToday: boolean;
  userToday: string;
};
const props = defineProps<{ id: string; busy: boolean; zone?: string }>();
const day = ref<Day>(),
  kind = ref("user"),
  title = ref(""),
  month = ref(1),
  date = ref(1),
  error = ref(""),
  saving = ref(false);
let revision = 0;
async function sync(method = "GET", item?: Entry) {
  const token = ++revision;
  if (method !== "GET") saving.value = true;
  try {
    const label =
      item?.label ?? (kind.value === "user" ? "用户生日" : title.value.trim());
    const response = await fetch(
      "/api/profiles/" + props.id + "/calendar",
      method === "GET"
        ? {}
        : {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              label,
              kind: kind.value === "anniversary" ? kind.value : "birthday",
              md: month.value + "-" + date.value,
            }),
          },
    );
    if (!response.ok) throw Error();
    const value = await response.json();
    if (revision !== token) return;
    day.value = value;
    error.value = "";
    if (method === "POST") title.value = "";
  } catch {
    error.value = method === "GET" ? "日历暂时打不开。" : "请检查名称和日期。";
  } finally {
    if (token === revision) saving.value = false;
  }
}
watch(
  () => [props.zone, props.busy],
  () => {
    if (!saving.value) void sync();
  },
  { immediate: true },
);
const timer = window.setInterval(() => {
  if (!document.hidden && !saving.value) void sync();
}, 60000);
onBeforeUnmount(() => {
  revision++;
  clearInterval(timer);
});
</script>
<template>
  <section class="dates">
    <div v-if="day" class="date">
      <CalendarDays /><strong>{{ day.date }} · {{ day.weekday }}</strong
      ><span>农历{{ day.lunar }}</span>
    </div>
    <p v-if="day">
      {{
        [
          ...day.special
            .filter((e) => e.label !== "用户生日")
            .map((e) => e.label),
          ...(day.userBirthdayToday ? ["你的生日"] : []),
          ...day.festivals,
          day.term,
        ]
          .filter(Boolean)
          .join(" · ")
      }}
    </p>
    <details v-if="day">
      <summary>特别日子 · {{ day.dates.length }}</summary>
      <div
        class="date"
        v-for="entry in day.dates"
        :key="entry.label + entry.md"
      >
        <span>{{ entry.md.replace("-", " / ") }}</span><b>{{
          entry.label === "用户生日" ? "我的生日" : entry.label
        }}</b>
        <button
          v-if="!entry.role"
          :disabled="saving"
          :aria-label="'删除' + entry.label"
          @click="sync('DELETE', entry)"
        >
          <Trash2 />
        </button>
      </div>
      <form @submit.prevent="sync('POST')">
        <select v-model="kind" aria-label="日期类型">
          <option value="user">我的生日</option>
          <option value="birthday">其他生日</option>
          <option value="anniversary">纪念日</option>
        </select>
        <input
          v-if="kind !== 'user'"
          v-model="title"
          required
          maxlength="42"
          placeholder="例如 小雨的生日"
          aria-label="特别日子名称"
        />
        <div class="date">
          <select v-model.number="month" aria-label="月份">
            <option v-for="i in 12" :key="i" :value="i">{{ i }} 月</option>
          </select>
          <select v-model.number="date" aria-label="日期">
            <option
              v-for="i in new Date(Date.UTC(2000, month, 0)).getUTCDate()"
              :key="i"
              :value="i"
            >
              {{ i }} 日
            </option>
          </select>
          <button :disabled="saving || !date">保存</button>
        </div>
      </form>
      <small
        >按公历每年重复。你的生日按你的时区计算，其他日期按角色所在地计算。</small
      >
    </details>
    <small v-if="error" role="alert">{{ error }}</small>
  </section>
</template>
<style scoped>
.dates {
  padding: 10px 0;
  border-block: 1px solid var(--line);
  font-size: 13px;
}
.date {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 5px 0 8px;
}
.date svg {
  width: 15px;
  height: 15px;
  flex: none;
}
.date span,
small {
  color: var(--muted);
  font-size: 12px;
}
.date b {
  flex: 1;
  overflow-wrap: anywhere;
  font-weight: 400;
}
.dates p,
.dates summary {
  color: var(--accent);
  margin: 7px 0;
  cursor: pointer;
}
form {
  display: grid;
  gap: 6px;
  padding-top: 8px;
}
input,
select {
  min-width: 0;
  width: 100%;
  font-size: 13px;
  padding: 8px;
}
button {
  white-space: nowrap;
  color: var(--accent);
}
</style>
