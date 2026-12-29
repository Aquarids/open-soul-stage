<script setup lang="ts">
import { computed, ref, onBeforeUnmount, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  ArrowLeft,
  ArrowRight,
  Upload,
  ImagePlus,
  Check,
  RefreshCw,
  Download,
  Sparkles,
  Eye,
  Send,
  X,
  MoonStar,
} from "lucide-vue-next";
import { read } from "../characters/data";
import { endpoint, stage, modelPath, phases, type Stage } from "./api";
import LiveStage from "./LiveStage.vue";
import "./generation.css";
const id = String(useRoute().params.id),
  router = useRouter(),
  base = endpoint(id);
const profile = await read(id);
const info = ref<Stage>(),
  error = ref(""),
  pending = ref(""),
  brief = ref(""),
  change = ref(""),
  input = ref(""),
  clearSource = ref(false);
const selected = ref(0),
  tab = ref<"reference" | "build" | "live">("reference");
const revision = computed(() =>
  info.value?.revisions.find((item) => item.id === selected.value),
);
const preview = computed(
  () =>
    (tab.value === "reference" && input.value) ||
    (revision.value ? base + "/images/" + selected.value : ""),
);
const source = computed(
  () =>
    input.value ||
    (!clearSource.value &&
    (revision.value?.hasSource || revision.value?.rawUpload)
      ? base +
        "/images/" +
        selected.value +
        (revision.value.rawUpload ? "" : "/source")
      : ""),
);
const imageInput = ref<HTMLInputElement>(),
  zipInput = ref<HTMLInputElement>();
const phase = ref("");
const advice = ref("");
const feedbackText = ref("");
const published = computed(() =>
  info.value?.revisions.find((x) => x.id === info.value?.workspace?.modelRef),
);
async function sendFeedback() {
  if (!published.value || busy.value || !feedbackText.value.trim()) return;
  await run("feedback", {
    revision: published.value.id,
    change: feedbackText.value.trim(),
  });
  if (!error.value) feedbackText.value = "";
}
const repair = computed(() => info.value?.repair);
const failedBuild = computed(
  () =>
    !!info.value?.workspace?.failure &&
    info.value.workspace.panel === "build" &&
    info.value.workspace.selected === selected.value &&
    !revision.value?.rawUpload,
);
const exhausted = computed(
  () =>
    failedBuild.value &&
    repair.value?.revision === selected.value &&
    repair.value.used >= repair.value.budget &&
    repair.value.budget > 0,
);
const busy = computed(
  () => phase.value || pending.value || info.value?.running || "",
);
const steps = [
  "body",
  "face",
  "layers",
  "handDirection",
  "mouth",
  "rigging",
  "validating",
  "poses",
  "saving",
];
const phaseNumber = computed(() => steps.indexOf(busy.value) + 1);
const modelVersion = computed(
  () =>
    info.value?.revisions.findIndex(
      (x) => x.id === info.value?.workspace?.modelRef,
    ) ?? -1,
);
function pick(n: number) {
  selected.value = n;
  brief.value = revision.value?.brief || "";
  input.value = "";
  clearSource.value = false;
  change.value = "";
  tab.value = "reference";
}
let poll: number | undefined;
let progressTimer: number | undefined;
let disposed = false;
let followBuild = false;
function restore(data: Stage) {
  info.value = data;
  pick(data.workspace?.selected || data.revisions[0]?.id || 0);
  if (!data.revisions.length && !brief.value)
    brief.value = data.initialization?.appearance ?? "";
  tab.value =
    data.workspace?.panel ||
    (data.model ? "live" : revision.value?.approved ? "build" : "reference");
  error.value =
    revision.value?.rawUpload &&
    data.workspace?.failure.startsWith("视觉定位失败")
      ? "原图的姿势或衣摆影响了关节定位，请先生成适合建模的全身立绘。"
      : data.workspace?.failure || "";
}
async function refresh() {
  try {
    const data = await stage(id);
    if (disposed) return;
    if (
      followBuild &&
      !data.running &&
      data.model &&
      data.workspace?.panel === "live" &&
      !data.workspace?.failure
    ) {
      await router.replace("/characters/" + id + "/voice");
      return;
    }
    if (data.running && !data.model) followBuild = true;
    restore(data);
    if (data.running) poll = window.setTimeout(refresh, 1800);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
onMounted(refresh);
onBeforeUnmount(() => {
  disposed = true;
  clearTimeout(progressTimer);
  clearTimeout(poll);
});
let sequence = 0;
async function pollProgress(ticket: number) {
  try {
    const result = await fetch(base + "/progress");
    if (result.ok) {
      const { running, repair } = await result.json();
      if (sequence === ticket && running && info.value)
        info.value.repair = repair;
      if (sequence === ticket && running) phase.value = running;
    }
  } catch {}
  if (!disposed && sequence === ticket)
    progressTimer = window.setTimeout(() => pollProgress(ticket), 1200);
}
async function run(action: string, extra: Record<string, unknown> | File = {}) {
  if (busy.value || !info.value) return;
  const ticket = ++sequence;
  pending.value = action;
  if (["build", "approve", "feedback", "rebind"].includes(action))
    info.value.repair = null;
  error.value = "";
  progressTimer = window.setTimeout(() => pollProgress(ticket), 500);
  try {
    const result = await stage(
      id,
      action,
      extra instanceof File ? extra : { revision: selected.value, ...extra },
    );
    if (
      !disposed &&
      result.model &&
      (action === "import" ||
        action === "build" ||
        (action === "approve" &&
          extra &&
          "buildNow" in extra &&
          extra.buildNow === true))
    ) {
      await router.replace("/characters/" + id + "/voice");
      return;
    }
    if (action === "review") {
      info.value = result;
    } else {
      restore(result);
      advice.value = "";
    }
  } catch (e) {
    if (
      !disposed &&
      ["approve", "build", "feedback", "rebind"].includes(action)
    )
      await refresh();
    error.value = (e as Error).message;
  } finally {
    sequence++;
    clearTimeout(progressTimer);
    pending.value = "";
    phase.value = "";
  }
}
async function filePicked(zip: boolean) {
  const field = (zip ? zipInput : imageInput).value!;
  const file = field.files?.[0];
  field.value = "";
  if (!file) return;
  error.value = "";
  if (zip) {
    if (info.value?.model && !confirm("通过校验后将替换当前模型，继续吗？"))
      return;
    if (file.size > 64 * 1024 * 1024) {
      error.value = "模型包不能超过 64 MB。";
      return;
    }
    return run("import", file);
  }
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  ) {
    error.value = "请选择 10 MB 以内的 PNG、JPEG 或 WebP。";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    input.value = String(reader.result);
    clearSource.value = false;
  };
  reader.onerror = () => (error.value = "无法读取图片。");
  reader.readAsDataURL(file);
}
function generate() {
  run("generate", {
    brief: brief.value,
    input: input.value,
    clearSource: clearSource.value,
  });
}
function build(approve = false, change = "") {
  if (!info.value?.model || confirm("建模成功后将替换当前模型，继续吗？"))
    run(approve ? "approve" : "build", { buildNow: true, change });
}
</script>
<template>
  <main class="wrap page studio" v-if="profile?.done">
    <RouterLink class="back" to="/characters"><ArrowLeft />通讯录</RouterLink>
    <div class="row">
      <h1>{{ profile.identity.name }}的形象</h1>
      <RouterLink v-if="!info?.model" :to="'/characters/' + id" class="btn"
        >查看档案</RouterLink
      >
      <RouterLink
        v-if="info?.model"
        :to="'/characters/' + id + '/voice'"
        class="btn"
        >试听声音 <ArrowRight
      /></RouterLink>
    </div>
    <p
      v-if="info?.initialization?.avatar === 'import' && !info.model"
      class="hint"
    >
      可以直接导入 Live2D 模型包，跳过绘制与建模。
    </p>
    <div class="tabs">
      <button
        :class="{ chosen: tab === 'reference' }"
        @click="tab = 'reference'"
      >
        参考图
      </button>
      <button
        :disabled="!revision?.approved"
        :class="{ chosen: tab === 'build' }"
        @click="tab = 'build'"
      >
        角色建模
      </button>
      <button
        :disabled="!info?.model"
        :class="{ chosen: tab === 'live' }"
        @click="tab = 'live'"
      >
        Live2D
      </button>
      <button
        :disabled="!!busy || !info"
        class="import"
        @click="zipInput?.click()"
      >
        <Upload />导入 Live2D
      </button>
      <input
        hidden
        type="file"
        accept=".zip"
        ref="zipInput"
        @change="filePicked(true)"
      />
    </div>
    <p role="alert" v-if="error">{{ error }}</p>
    <div v-if="busy" class="job" role="status">
      <div>
        <span class="pulse"></span>{{ phases[busy] || "处理中" }}…
        <small v-if="phaseNumber">{{ phaseNumber }} / {{ steps.length }}</small>
      </div>
      <div v-if="phaseNumber" class="milestones">
        <i
          v-for="(_, i) in steps"
          :key="i"
          :class="{ reached: i < phaseNumber }"
        />
      </div>
      <small
        v-if="
          repair?.used &&
          (pending === 'build' ||
            pending === 'approve' ||
            pending === 'feedback' ||
            pending === 'rebind' ||
            pending === 'mouth' ||
            (!pending && tab === 'build'))
        "
        >自动修正 {{ repair.used }} / {{ repair.budget }} ·
        {{
          repair.kind === "mouth"
            ? "重新生成嘴型"
            : repair.kind === "hands"
              ? "修正手势方向"
              : repair.kind === "fit"
                ? "校准腕宽和掌宽"
                : repair.kind === "locate"
                  ? "重新定位"
                  : "调整立绘并重新建模"
        }}</small
      >
      <small>可以回到通讯录，稍后继续查看。</small>
    </div>
    <div class="stage-layout" v-if="info">
      <div class="panel canvas">
        <LiveStage
          checks
          v-if="tab === 'live' && info.model"
          :key="info.model.version"
          :url="modelPath(id, info.model)"
        />
        <img v-else-if="preview" :src="preview" alt="角色参考图" />
        <div class="dream" v-else>
          <MoonStar />
          <h2>你记得我的样子吗？</h2>
          <p>可以给我一张照片，也可以让我自己来。</p>
        </div>
      </div>
      <aside class="panel">
        <p
          class="hint"
          v-if="!busy && revision && tab !== 'live' && !revision.rawUpload"
        >
          建模会用视觉模型定位和检查六个动作。<span v-if="info.configured.image"
            >首次建模会分别生成人物部件和嘴型，可能产生两次生图费用。</span
          >
          <RouterLink to="/settings/general">自动修正</RouterLink
          >{{
            info.repairLimit
              ? "最多 " + info.repairLimit + " 次，可能重新绘图并产生额外费用。"
              : "已关闭。"
          }}
        </p>
        <template v-if="tab === 'reference'">
          <h2>全身立绘</h2>
          <p>
            可以上传任意姿势的参考图，也可以只用档案。我们会保留人物特征，画成正面站立、双臂张开、双脚分开的全身立绘。
          </p>
          <fieldset :disabled="!!busy">
            <textarea
              v-model="brief"
              maxlength="2000"
              rows="3"
              placeholder="比如，头发刚好到肩膀，喜欢穿宽松的毛衣。"
              aria-label="外貌要求"
            ></textarea>
            <input
              ref="imageInput"
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              @change="filePicked(false)"
            />
            <div v-if="source" class="row">
              <img class="thumb" :src="source" alt="上传的参考图" /><button
                @click="imageInput?.click()"
              >
                更换图片</button
              ><button
                aria-label="移除图片"
                @click="
                  input = '';
                  clearSource = true;
                "
              >
                <X />
              </button>
            </div>
            <button v-else @click="imageInput?.click()">
              <ImagePlus />上传参考图
            </button>
            <button
              class="primary"
              :disabled="!info.configured.image || !info.configured.management"
              @click="generate"
            >
              <component :is="revision ? RefreshCw : Sparkles" />{{
                input || revision?.rawUpload
                  ? "生成全身立绘"
                  : revision
                    ? "重新生成"
                    : "生成全身立绘"
              }}
            </button>
            <small
              >设计依据会发给管理模型，参考图和绘制要求会发给生图服务。为方便绑定，长裙可能会调整到膝盖上方。重新生成使用上方输入，修改使用当前成图。</small
            >
          </fieldset>
          <p
            v-if="!info.configured.image || !info.configured.management"
            class="hint"
          >
            请先配置
            <RouterLink
              :to="
                !info.configured.management
                  ? '/settings/llm/management/general'
                  : '/settings/llm/management/image'
              "
              >{{
                !info.configured.management ? "管理" : "图像生成"
              }}</RouterLink
            >
            后可生图。也可以直接导入模型。
          </p>
          <template v-if="revision">
            <div class="versions">
              <button
                v-for="(item, i) in info.revisions"
                :key="item.id"
                :disabled="!!busy"
                :aria-pressed="selected === item.id"
                @click="pick(item.id)"
              >
                第 {{ info.revisions.length - i }} 版{{
                  item.approved ? " ✓" : ""
                }}
              </button>
            </div>
            <p v-if="input || revision.rawUpload" class="note">
              这是上传的原图。生成全身立绘后，再确认是否建模。
            </p>
            <template v-else>
              <p class="note" v-if="revision.note">{{ revision.note }}</p>
              <details>
                <summary>设计说明</summary>
                <p>{{ revision.design }}</p>
              </details>
              <textarea
                v-model="change"
                aria-label="修改意见"
                rows="2"
                maxlength="1200"
                placeholder="想改哪里？比如，把发夹换成银色。"
              ></textarea>
              <div class="row">
                <button
                  :disabled="!!busy || !info.configured.vision"
                  @click="run('review')"
                >
                  <Eye />视觉检查</button
                ><button
                  :disabled="!!busy || !change.trim()"
                  @click="run('edit', { change })"
                >
                  <Send />修改
                </button>
              </div>
              <p v-if="revision.review">{{ revision.review }}</p>
              <button
                v-if="info.configured.vision"
                class="primary pass"
                :disabled="!!busy"
                @click="build(true)"
              >
                <Check />通过并自动建模
              </button>
              <button class="pass" :disabled="!!busy" @click="run('approve')">
                <Check />通过并进入建模
              </button>
            </template>
          </template>
          <small v-else
            >已有模型？右上角可导入含一个 .model3.json 的 ZIP
            包，直接进入预览。</small
          >
        </template>
        <template v-else-if="tab === 'build'">
          <h2>全身建模</h2>
          <div v-if="revision?.rawUpload" class="hint">
            <p>
              可以用这张图重新画一版。双臂会向两侧伸展，遮住膝盖的衣摆会适当缩短。原图保留，生成后请确认新版。
            </p>
            <button
              class="primary"
              :disabled="
                !!busy || !info.configured.management || !info.configured.image
              "
              @click="
                run('generate', { useCurrent: true, brief: revision?.brief })
              "
            >
              按这张图生成全身立绘
            </button>
          </div>
          <div v-if="failedBuild && !busy" class="hint">
            <p v-if="exhausted">
              已自动修正 {{ repair?.used }} 次，仍未完成建模。已暂停。
            </p>
            <p v-else-if="repair?.used">
              本轮已自动修正 {{ repair.used }} / {{ repair.budget }} 次。
            </p>
            <p>可以直接重试，或告诉我哪里需要改。两种方式都会重新计数。</p>
            <textarea
              v-model="advice"
              maxlength="1200"
              rows="3"
              aria-label="建模修改建议"
              placeholder="比如，把长发拢到肩后，袖口收紧一些。"
              @keydown.ctrl.enter.prevent="
                advice.trim() && build(false, advice.trim())
              "
            ></textarea>
            <div class="row">
              <button :disabled="!info.configured.vision" @click="build()">
                <RefreshCw />重试
              </button>
              <button
                class="primary"
                :disabled="
                  !advice.trim() ||
                  !info.configured.vision ||
                  !info.configured.management ||
                  !info.configured.image
                "
                @click="build(false, advice.trim())"
              >
                <Send />按建议修改并重试
              </button>
            </div>
          </div>
          <template v-else-if="!revision?.rawUpload">
            <p>
              保留立绘的五官、发饰和服装，分离双臂、双手、双腿与鞋靴，补齐关节并绑定动作。
            </p>
            <p v-if="!info.configured.vision" class="hint">
              请先设置
              <RouterLink to="/settings/llm/management/vision"
                >视觉检查</RouterLink
              >。
            </p>
            <button
              class="route primary"
              :disabled="!!busy || !info.configured.vision"
              @click="build()"
            >
              生成全身模型 <ArrowRight />
            </button>
            <p>
              视觉检查会分别读取全身图和头部放大图，定位关节和部件。正面透明底、手臂与身体分开、双腿之间留有空隙时效果更好。建模后可在预览中试跳。
            </p>
          </template>
        </template>
        <template v-else-if="info.model">
          <h2>试试动作</h2>
          <small v-if="modelVersion >= 0"
            >使用第 {{ info.revisions.length - modelVersion }} 版立绘生成</small
          >
          <p>
            {{
              info.model.route === "import"
                ? "已导入模型，跳过参考图与建模。"
                : "模型已生成。"
            }}
          </p>
          <p v-if="info.model.route === 'fullbody'">
            点击角色下方的表情或动作即可播放。打开「骨架与五官」可逐帧检查手腕、掌心和面部的对齐。全身动作和跳舞使用
            SoulStage 播放器，通用 Live2D 播放器读取标准模型和基础动作。
          </p>
          <section v-if="published?.hasMaterials" class="model-feedback">
            <h3>哪里需要调整？</h3>
            <div
              v-if="info.feedback?.length"
              class="feedback-log"
              role="log"
              aria-label="形象修正记录"
              :key="info.feedback.at(-1)?.id"
            >
              <p
                v-for="line in [...info.feedback].reverse()"
                :key="line.id"
                :class="line.role"
              >
                <small>{{ line.role === "user" ? "你" : "工作台" }}</small>{{
                  line.content
                }}
              </p>
            </div>
            <form @submit.prevent="sendFeedback">
              <textarea
                v-model="feedbackText"
                rows="3"
                maxlength="1200"
                aria-label="成品修改意见"
                placeholder="比如，握拳时手腕突然变细了，手掌也偏窄。"
                :disabled="!!busy"
                @keydown.ctrl.enter.prevent="sendFeedback"
              ></textarea>
              <button
                class="primary"
                :disabled="
                  !!busy ||
                  !feedbackText.trim() ||
                  !info.configured.management ||
                  !info.configured.vision
                "
              >
                <Send />发送并修正
              </button>
            </form>
            <small v-if="!info.configured.management || !info.configured.vision"
              >请先配置管理和视觉检查模型。</small
            >
            <small v-else
              >手部比例优先用已有部件调整。外观修改可能重新生图并收费。通过复查后才会替换模型。</small
            >
          </section>
          <details class="annotation" v-if="info.model.face" open>
            <summary>五官辅助线与闭眼检查</summary>
            <a
              :href="base + '/models/' + info.model.version + '/face.png'"
              target="_blank"
              rel="noopener"
            >
              <img
                style="width: 100%"
                :src="base + '/models/' + info.model.version + '/face.png'"
                alt="原立绘、重建睁眼和闭眼的五官对齐图"
            /></a>
            <small
              >左起为参考图、睁眼和闭眼。下排叠加原立绘的五官辅助线，点击可放大。</small
            >
          </details>
          <details
            class="annotation"
            v-if="info.model.mouths || published?.hasMaterials"
          >
            <summary>嘴型检查与修正</summary>
            <template v-if="info.model.mouths">
              <a
                :href="base + '/models/' + info.model.version + '/mouths.png'"
                target="_blank"
                rel="noopener"
                ><img
                  style="width: 100%"
                  :src="base + '/models/' + info.model.version + '/mouths.png'"
                  alt="闭口、微笑、张嘴、嘟嘴"
              /></a>
              <small>从左到右为闭口、微笑、张嘴、嘟嘴。点击图片放大。</small>
            </template>
            <template v-if="published?.hasMaterials">
              <p>
                按当前立绘重新生成四种嘴型，保留其他部件。会产生生图和视觉检查费用，复查通过后更新模型。
              </p>
              <button
                :disabled="
                  !!busy || !info.configured.image || !info.configured.vision
                "
                @click="run('mouth', { revision: published.id })"
              >
                重新生成嘴型
              </button>
            </template>
          </details>
          <details v-if="published?.hasMaterials" class="annotation">
            <summary>用现有部件重新绑定</summary>
            <p>
              优先复用已有部件，重新绑定并检查。发现问题会按通用设置自动修正，可能产生模型费用。
            </p>
            <button
              :disabled="!!busy || !info.configured.vision"
              @click="run('rebind', { revision: published.id })"
            >
              重新绑定
            </button>
          </details>
          <details v-if="info.model.poses" class="annotation">
            <summary>查看动作检查图</summary>
            <img
              style="width: 100%"
              alt="动作与手势切换检查"
              :src="base + '/models/' + info.model.version + '/poses.png'"
            />
          </details>
          <details v-if="info.model.annotated" class="annotation">
            <summary>查看自动定位结果</summary>
            <p>
              红点是绑定关节，黄线是骨架，紫色虚线是视觉模型标出的区域，绿色框是实际分层范围。
            </p>
            <a
              :href="base + '/models/' + info.model.version + '/landmarks.png'"
              target="_blank"
              rel="noopener"
              ><img
                style="width: 100%"
                alt="全身关节与部件定位图"
                :src="
                  base + '/models/' + info.model.version + '/landmarks.png'
                "
            /></a>
          </details>
          <a :href="base + '/model.zip'" class="btn"
            ><Download />下载 Live2D 模型包</a
          >
          <button
            class="primary pass"
            @click="router.push('/characters/' + id + '/voice')"
          >
            试听声音 <ArrowRight />
          </button>
        </template>
      </aside>
    </div>
  </main>
  <main class="wrap page" v-else>请先完成角色设定。</main>
</template>
