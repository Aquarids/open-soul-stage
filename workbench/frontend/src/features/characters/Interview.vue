<script setup lang="ts">
import Personality from "./Personality.vue";
import Background from "./Background.vue";
import { computed, ref, watch, onUnmounted } from "vue";
import { onBeforeRouteLeave, useRouter, useRoute } from "vue-router";
import {
  Store,
  ArrowLeft,
  ArrowRight,
  Check,
  PenLine,
  ChevronLeft,
  MoonStar,
} from "lucide-vue-next";
import {
  read,
  save,
  type Initialization,
  blank,
  initialStep,
  followupAnswers,
  creationPath,
  interviewSteps,
  baseFields,
  fixed,
  enabled,
  checked,
  checkModel,
} from "./data";

const router = useRouter(),
  route = useRoute();
const id = String(route.params.id || route.query.draft || "");
let unavailable = false;
const existing = id
  ? await read(id).catch(() => {
      unavailable = true;
      return null;
    })
  : null;
const missing = !!id && !existing;
const plan = ref(await checkModel());
const questions = computed(() => plan.value?.fixed ?? fixed);
const coreCount = computed(
  () => plan.value?.followupAt ?? questions.value.length - 1,
);
const followups = computed(() => enabled.value && plan.value?.followups !== 0);
const p = ref(existing || blank(questions.value));
async function evaluateFlow() {
  if (!plan.value?.reactive) return;
  const response = await fetch("/api/interview/flow", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(p.value),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("无法读取初始化流程");
  const next: Initialization = await response.json();
  plan.value = next;
}
if (existing && !existing.done)
  await evaluateFlow().catch(() => {
    unavailable = true;
  });
if (!missing && !p.value.done)
  p.value.step = initialStep(p.value, questions.value, coreCount.value);
const editing = ref(!existing?.done);
const busy = ref(false),
  failed = ref(false),
  error = ref("");
const controller = new AbortController();
onUnmounted(() => controller.abort());
const all = computed(() =>
  interviewSteps(p.value, questions.value, coreCount.value),
);
const step = computed(() =>
  p.value.step === "review"
    ? all.value.length
    : all.value.findIndex((item) => item.key === p.value.step),
);
const q = computed(() => all.value[step.value]);
const noticeStep = computed(() => q.value?.kind === "notice");
const last = computed(() => q.value?.key === "background");
const multi = computed(() => q.value?.multi);
const processing = ref(false);
const options = computed(() => {
  if (q.value?.key === "identity.nickname" && p.value.identity.name)
    return [p.value.identity.name];
  return q.value?.options || [];
});
const answer = computed(() => q.value?.answer || "");
const choices = computed(() =>
  multi.value ? answer.value.split("、") : [answer.value],
);
const placeholder = computed(() => q.value?.placeholder || "你觉得呢？");
const editingDescription = ref(false);
const originalDescription = ref("");
function editField(index: number) {
  if (all.value[index].key === "personality.description") {
    originalDescription.value = p.value.personality.description;
    editingDescription.value = true;
  }
  void go(index);
}
async function returnFromDescription(cancel = false) {
  if (cancel) p.value.personality.description = originalDescription.value;
  await go(all.value.length);
  editingDescription.value = false;
}
watch(
  () => [baseFields(p.value), p.value.extraAnswers],
  () => {
    if (
      !p.value.done &&
      !editingDescription.value &&
      step.value < coreCount.value
    )
      p.value.needsFollowups = true;
  },
  { deep: true, flush: "sync" },
);
const typed = ref("");
const month = ref(0),
  day = ref(0);
const days = computed(() =>
  new Date(Date.UTC(2000, month.value, 0)).getUTCDate(),
);
function birthday() {
  if (day.value > days.value) day.value = 0;
  p.value.identity.birthday =
    month.value && day.value ? month.value + "月" + day.value + "日" : "";
}
const selected = ref<string[]>([]);
watch(
  () => p.value.step,
  () => {
    if (q.value?.key === "identity.birthday") {
      const date = answer.value.match(/^(\d+)月(\d+)日$/);
      month.value = Number(date?.[1] || 0);
      day.value = Number(date?.[2] || 0);
    }
    selected.value = choices.value.filter((v) => options.value.includes(v));
    typed.value = choices.value
      .filter((v) => !options.value.includes(v))
      .join("、");
  },
  { immediate: true },
);
function input(value: string) {
  typed.value = value;
  if (q.value?.key === "identity.age") {
    const years = Number.parseInt(value, 10);
    p.value.identity.age =
      /^\d+\s*岁?$/.test(value.trim()) &&
      Number.isSafeInteger(years) &&
      years >= 16
        ? years + " 岁"
        : "";
    return;
  }
  const tags = multi.value ? selected.value : [];
  q.value.answer = [...tags, value].filter(Boolean).join("、");
}
function select(value: string) {
  if (busy.value || moving.value) return;
  if (!multi.value) {
    typed.value = "";
    q.value.answer = value;
    void next();
  } else {
    selected.value = selected.value.includes(value)
      ? selected.value.filter((v) => v !== value)
      : [value, ...selected.value];
    input(typed.value);
  }
}
const saving = ref(false);
let pending: Promise<boolean> = Promise.resolve(true);
let queued = false;
function persist() {
  if (saving.value) {
    queued = true;
    return pending;
  }
  saving.value = true;
  pending = (async () => {
    try {
      do {
        queued = false;
        await save(p.value);
      } while (queued);
      error.value = "";
      return true;
    } catch {
      error.value = "无法保存到工作台，请检查连接并重试。";
      return false;
    } finally {
      saving.value = false;
    }
  })();
  return pending;
}
onBeforeRouteLeave(async () => {
  if (!(await pending)) return confirm("更改尚未保存，仍然离开吗？");
});
watch(
  p,
  () => {
    if (!p.value.done) {
      if (!route.params.id && !route.query.draft)
        void router.replace({ query: { draft: p.value.id } });
      void persist();
    }
  },
  { deep: true },
);
const moving = ref(false);
const fading = ref(false);
const questionTitle = ref<HTMLElement>();
const progress = computed(
  () => (100 * Math.max(0, step.value)) / all.value.length,
);
const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
async function go(i: number) {
  if (moving.value) return;
  moving.value = true;
  const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (motion) {
    await pause(110);
    fading.value = true;
    await pause(210);
  }
  if (controller.signal.aborted) return;
  failed.value = false;
  editing.value = true;
  p.value.step = all.value[i]?.key ?? "review";
  if (motion) await pause(240);
  fading.value = false;
  moving.value = false;
  window.scrollTo({ top: 0 });
  requestAnimationFrame(() =>
    questionTitle.value?.focus({ preventScroll: true }),
  );
}
function firstMissing() {
  return all.value.findIndex(
    (item) =>
      item.kind !== "notice" &&
      item.key !== "background" &&
      !item.answer.trim(),
  );
}
async function next(skip = false) {
  if (
    (!last.value && !noticeStep.value && !answer.value.trim()) ||
    processing.value ||
    busy.value ||
    moving.value
  )
    return;
  const profile = p.value,
    key = q.value.key,
    previous = step.value;
  if (!noticeStep.value && key !== "personality.description")
    q.value.answer = answer.value.trim();
  busy.value = true;
  error.value = "";
  try {
    await evaluateFlow();
    const at = coreCount.value;
    const current = all.value.findIndex((x) => x.key === key);
    if (current < 0) {
      const missing = firstMissing();
      await go(missing < 0 ? Math.min(previous, all.value.length) : missing);
      return;
    }
    if (current === at - 1 && profile.needsFollowups) {
      if (
        profile.dynamicAnswers.length &&
        !failed.value &&
        !confirm(
          "基础设定有变化。重新生成生活问题会替换之前的追问和回答，继续吗？",
        )
      )
        return;
      let items = [];
      if (followups.value && !skip) {
        const res = await fetch("/api/interview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...baseFields(profile),
            extraAnswers: profile.extraAnswers,
            background: profile.background,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          failed.value = true;
          return;
        }
        items = await res.json();
      }
      profile.dynamicAnswers = followupAnswers(items);
      profile.needsFollowups = false;
      await evaluateFlow();
    }
    let dest = all.value.findIndex((x) => x.key === key) + 1;
    if (editingDescription.value || dest >= all.value.length) {
      editingDescription.value = false;
      const missing = firstMissing();
      dest = missing < 0 ? all.value.length : missing;
    }
    await go(dest);
  } catch {
    error.value = "暂时无法继续，请重试。";
  } finally {
    busy.value = false;
  }
}
async function finish() {
  const missing = firstMissing();
  if (missing >= 0) {
    await go(missing);
    return;
  }
  const profile = p.value;
  if (profile.extraAnswers) {
    for (const key of Object.keys(profile.extraAnswers)) {
      const item = all.value.find((q) => q.key === key && q.kind === "ask");
      if (!item) delete profile.extraAnswers[key];
      else profile.extraAnswers[key].title = item.title;
    }
  }
  if (coreCount.value < 0) profile.dynamicAnswers = [];
  const creating = !p.value.done;
  if (creating) p.value.created = Date.now();
  p.value.done = true;
  if (await persist()) void router.push(creationPath(p.value));
  else p.value.done = !!existing?.done;
}
</script>
<template>
  <main class="wrap page setup">
    <RouterLink class="back" to="/characters"><ArrowLeft />通讯录</RouterLink>
    <h1 v-if="missing">
      {{ unavailable ? "读取失败，请刷新重试" : "找不到这位伙伴" }}
    </h1>
    <template v-else>
      <div class="row setup-heading">
        <h1>
          {{ p.done ? (editing ? "编辑设定" : p.identity.name) : "认识新伙伴" }}
        </h1>
        <RouterLink
          v-if="!id && !route.query.draft && !p.done && step === 0"
          class="btn"
          to="/characters/market"
          ><Store />从市场导入</RouterLink
        >
        <small
          v-if="!p.done && !error && (route.query.draft || route.params.id)"
          >{{ saving ? "正在保存…" : "草稿已自动保存" }}</small
        >
      </div>
      <p v-if="error" role="alert">
        {{ error
        }}<button class="link" @click="p.done ? finish() : persist()">
          重试
        </button>
      </p>
      <div
        v-if="editing"
        class="meter"
        role="progressbar"
        aria-label="设定进度"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(progress)"
      >
        <div :style="{ width: progress + '%' }" />
      </div>
      <div v-if="q" class="interview" :class="{ fading }">
        <form @submit.prevent="next()" :key="step" class="question">
          <div class="phase">
            <MoonStar />{{ p.identity.name || "初次见面" }}
          </div>
          <h2 tabindex="-1" ref="questionTitle" aria-live="polite">
            <template
              v-if="
                q.key === 'identity.name' &&
                all[step - 1]?.key === 'identity.birthday' &&
                p.identity.birthday
              "
              >{{ p.identity.birthday }}，记住啦。<br /></template
            >{{ q.title }}
          </h2>
          <p
            v-if="q.key === 'identity.age'"
            :class="{ invalid: typed && !answer }"
          >
            我得满 16 岁哦。
          </p>
          <p v-if="multi">可以多选，也可以自己说说看。</p>
          <fieldset
            :disabled="busy || moving"
            :class="{ gender: q.key === 'identity.gender' }"
          >
            <Personality
              v-if="q.key === 'personality.description'"
              v-model="p.personality.description"
            />
            <Background
              v-if="last"
              v-model="p.background"
              :name="p.identity.name"
              :documents="plan?.documents"
              @working="processing = $event"
            />
            <template v-if="q.key === 'identity.birthday'">
              <select aria-label="生日月份" v-model="month" @change="birthday">
                <option disabled :value="0">几月</option>
                <option v-for="m in 12" :key="m" :value="m">{{ m }} 月</option>
              </select>
              <select
                aria-label="生日日期"
                :disabled="!month"
                v-model="day"
                @change="birthday"
              >
                <option disabled :value="0">几日</option>
                <option v-for="d in days" :key="d" :value="d">
                  {{ d }} 日
                </option>
              </select>
            </template>
            <button
              v-for="opt in options"
              :key="opt"
              type="button"
              :aria-pressed="choices.includes(opt)"
              @click="select(opt)"
            >
              {{ opt }}<Check v-if="choices.includes(opt)" />
            </button>
            <input
              v-if="
                !last &&
                !noticeStep &&
                ![
                  'identity.gender',
                  'identity.birthday',
                  'personality.description',
                ].includes(q.key)
              "
              :inputmode="q.key === 'identity.age' ? 'numeric' : 'text'"
              aria-label="自己回答"
              :maxlength="
                ['identity.name', 'identity.nickname'].includes(q.key)
                  ? 24
                  : 160
              "
              :placeholder="placeholder"
              :value="typed"
              @input="input(($event.target as HTMLInputElement).value)"
            />
          </fieldset>
          <small v-if="step === coreCount - 1 && followups"
            >继续后，「灵魂」会根据前面的回答再问你几个问题。</small
          >
          <small v-if="step === coreCount - 1 && checked && !followups"
            >本次跳过动态追问。</small
          >
          <small v-if="last"
            >可以先留空。这里的文字会保存在档案里，聊天时供「灵魂」参考。</small
          >
          <div v-if="failed" role="alert">
            没能接上刚才的话，重试一下，或
            <button type="button" class="link" @click="next(true)">
              先跳过追问
            </button>
          </div>
          <div class="row controls">
            <button
              type="button"
              v-if="step"
              :disabled="busy || moving || processing"
              @click="
                editingDescription ? returnFromDescription(true) : go(step - 1)
              "
            >
              <ChevronLeft />{{ editingDescription ? "取消" : "上一步" }}
            </button>
            <button
              v-if="step > 0 || q.key !== 'identity.gender'"
              class="primary"
              type="submit"
              :disabled="
                moving ||
                processing ||
                (!last && !noticeStep && !answer.trim()) ||
                busy ||
                (!checked && step === coreCount - 1)
              "
            >
              {{
                editingDescription
                  ? "回到档案"
                  : busy
                    ? "让我想想…"
                    : failed
                      ? "重试"
                      : step === all.length - 1
                        ? answer.trim()
                          ? "看看我的档案"
                          : "先跳过"
                        : "继续"
              }}<ArrowRight />
            </button>
          </div>
        </form>
      </div>
      <section v-else class="panel review" :class="{ fading }">
        <h2>{{ editing ? "看看我的档案" : "伙伴档案" }}</h2>
        <dl v-for="(item, i) in all" :key="item.key">
          <dt>{{ item.label }}</dt>
          <dd>
            {{ item.kind === "notice" ? item.title : item.answer || "还没定"
            }}<button
              v-if="item.kind !== 'notice'"
              class="link"
              :aria-label="'编辑' + item.label"
              @click="editField(i)"
            >
              <PenLine />
            </button>
          </dd>
        </dl>
        <div class="row controls">
          <small>{{ p.dynamicAnswers.length ? "量身提问" : "自主填写" }}</small>
          <button
            v-if="editing"
            class="primary"
            :disabled="saving || moving"
            @click="finish"
          >
            <Check />{{ p.done ? "保存修改" : "开启这一生" }}
          </button>
          <RouterLink
            v-else
            class="btn"
            :to="'/characters/' + p.id + '/generation'"
            >继续制作</RouterLink
          >
        </div>
      </section>
    </template>
  </main>
</template>
<style scoped>
dd {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
select {
  width: min(calc(50% - 6px), 175px);
  font-size: 18px;
  text-align: center;
  text-align-last: center;
  padding: 16px 34px;
}
.invalid {
  color: #ffab94;
}
.hint {
  font-size: 13px;
}
.phase {
  overflow-wrap: anywhere;
}

.setup {
  max-width: 780px;
}
.setup-heading h1 {
  font-size: 21px;
}
.meter {
  height: 4px;
  background: var(--light);
  border-radius: 9px;
  margin: 24px 0 0;
  overflow: hidden;
}
.meter div {
  height: 100%;
  background: linear-gradient(90deg, #c49288, var(--accent));
  transition: width 0.24s ease-in-out;
}
.interview,
.review {
  transition:
    opacity 0.2s,
    transform 0.2s;
}
.fading {
  opacity: 0;
  transform: translateY(-7px);
  pointer-events: none;
}
.question,
.review {
  animation: fade-in 0.36s ease-out backwards;
}
.fading .question,
.review.fading {
  animation: none;
}
.question {
  max-width: 620px;
  margin: auto;
  padding: clamp(42px, 10svh, 104px) 0 12px;
  text-align: center;
}
.phase {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  font-size: 13px;
  color: var(--accent);
  letter-spacing: 0.12em;
}
h2 {
  font: 400 clamp(26px, 3vw, 36px)/1.5 var(--serif);
  letter-spacing: 0.04em;
  margin: 20px 0 12px;
  overflow-wrap: anywhere;
  outline: none;
}
fieldset {
  justify-content: center;
  margin: 36px 0;
}
fieldset button {
  min-height: 52px;
  min-width: 110px;
  flex: 1 1 28%;
  font-size: 16px;
  border-radius: 16px;
}
fieldset button:hover {
  border-color: var(--accent);
}
.gender {
  max-width: 400px;
  margin-inline: auto;
  gap: 20px;
}
.gender button {
  min-height: 112px;
  font: 400 28px var(--serif);
}
input {
  margin-top: 10px;
  padding: 16px;
  font-size: 16px;
}
.controls {
  border: none;
  margin-top: 16px;
  padding: 0;
  min-height: 44px;
}
.question .controls button:first-child:not(.primary) {
  background: transparent;
  border-color: transparent;
  color: var(--muted);
}
.question .controls button:first-child:hover {
  color: var(--accent);
}
.review h2 {
  font-size: 23px;
  margin-top: 0;
}
@keyframes fade-in {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .question,
  .review {
    animation: none;
  }
  .meter div,
  .interview,
  .review {
    transition: none;
  }
}
@media (max-width: 600px) {
  .question {
    padding-top: 42px;
  }
  fieldset {
    margin: 24px 0;
  }
  fieldset:not(.gender) button {
    flex-basis: 40%;
    font-size: 15px;
    min-width: 0;
  }
}
</style>
