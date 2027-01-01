<script setup lang="ts">
import Workshop from "./Workshop.vue";
import CheckpointSettings from "./CheckpointSettings.vue";
import GeneralSettings from "./GeneralSettings.vue";
import {
  efforts,
  resolveFormat,
  reasoningParams,
} from "../../../src/adapters/models/reasoning.mjs";
import {
  protocolOf,
  type Protocol,
} from "../../../src/adapters/models/protocol.mjs";
import { paths, type ModelSlot } from "./settingsRoutes";
import {
  deepSeekUrl,
  deepSeekModels,
  deepSeekEfforts,
} from "../../../src/adapters/models/deepseek.mjs";
import { useRoute } from "vue-router";
import { ref, computed, watch, onMounted } from "vue";
import {
  Image,
  ScanEye,
  Film,
  AudioLines,
  MoonStar,
  Mic,
  Sparkles,
  Music2,
  BookOpen,
  Boxes,
  Archive,
  Brain,
  SlidersHorizontal,
  PlugZap,
  Copy,
  Check,
  ChevronRight,
} from "lucide-vue-next";
const providers = {
  compatible: ["OpenAI 兼容接口", ""],
  elevenlabs: ["ElevenLabs", "https://api.elevenlabs.io/v1"],
  fish: ["Fish Audio", "https://api.fish.audio/v1"],
  openai: ["OpenAI", "https://api.openai.com/v1"],
  deepseek: ["DeepSeek", deepSeekUrl],
  dashscope: [
    "阿里云百炼",
    "https://dashscope.aliyuncs.com/compatible-mode/v1",
  ],
};
type Config = {
  provider: keyof typeof providers;
  protocol: Protocol;
  url: string;
  model: string;
  thinking: boolean | null;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  reasoningFormat: "auto" | "deepseek" | "openai" | "toggle" | "combined";
  size?: string;
  seconds?: number;
  audioFormat?: "mp3" | "wav";
  instructions?: string;
  timeout: number;
  temperature: number | null;
  maxTokens: number | null;
  hasKey: boolean;
  disabled: boolean;
  configured: boolean;
  enabled: boolean;
  hostGateway: string;
};
const entries: {
  slot: ModelSlot;
  label: string;
  icon: typeof Image;
  info: string;
}[] = [
  {
    slot: "management",
    label: "管理模型",
    icon: BookOpen,
    info: "负责文档整理、联网搜索、场景规划和环境交互。",
  },
  {
    slot: "evolution",
    label: "自进化",
    icon: Brain,
    info: "负责扩展开发、代码补丁和故障修复。关闭后保留已启用的补丁，暂停主动学习和自动代码修复。联网学习还需管理模型支持搜索。",
  },
  {
    slot: "image",
    label: "图像生成",
    icon: Image,
    info: "生成角色参考图，按输入图片和修改意见重绘。测试仅生成一张简单图片，会产生一次生图费用。",
  },
  {
    slot: "vision",
    label: "视觉检查",
    icon: ScanEye,
    info: "检查参考图并定位角色部件。测试会发送一张小图片。",
  },
  {
    slot: "audio",
    label: "音频检查",
    icon: AudioLines,
    info: "预留给天理的音频检查接口，当前没有自动任务调用。测试通过 input_audio 发送 0.25 秒 WAV 提示音。",
  },
  {
    slot: "video",
    label: "视频检查",
    icon: Film,
    info: "预留给天理的视频检查接口，当前没有自动任务调用。测试使用 1 秒无声 MP4，仅读一帧。",
  },
  {
    slot: "soul",
    label: "对话模型",
    icon: MoonStar,
    info: "负责角色的内心独白、技能选择和对话。下方思考模式只控制模型自身的推理。",
  },
  {
    slot: "sight",
    label: "角色视觉",
    icon: ScanEye,
    info: "看你分享的图片，照镜子检视自己的新衣、表情和动作。与天理视觉检查独立。测试只发送一张小图。",
  },
  {
    slot: "hearing",
    label: "角色听觉",
    icon: AudioLines,
    info: "用于私聊、世界和直播的语音输入，也能听你分享的录音。长按或开启自由麦后，录音会发送到此模型转成文字，可能产生费用。测试只发送 0.25 秒提示音。",
  },
  {
    slot: "watch",
    label: "角色视频",
    icon: Film,
    info: "查看你分享的公开视频和 MP4。每次读取最多 90 秒无声画面。直接发送 MP4。未单独配置时使用角色视觉模型，需支持原生视频输入。测试只发送 1 秒无声视频。",
  },
  {
    slot: "reflex",
    label: "潜意识模型",
    icon: Sparkles,
    info: "只看刚收到的这一句话，快速决定下意识的小动作和表情。未单独配置时使用对话模型，独立请求，不携带历史。关闭深度思考，最多输出 128 个 Token，3.5 秒内没有结果就跳过。",
  },
  {
    slot: "speech",
    label: "配音模型",
    icon: Mic,
    info: "角色会根据自己的设定匹配音色。测试只读一句「你好」，可能产生费用。",
  },
  {
    slot: "music",
    label: "配乐与歌声",
    icon: Music2,
    info: "创作纯音乐或演唱原创歌词。日常说话仍使用配音模型，歌声由音乐模型生成，音色可能不同。测试将生成 3 秒纯音乐，会消耗额度。",
  },
];
const { slot } = defineProps<{
  slot: ModelSlot | "general" | "checkpoints" | "workshop";
}>();
const entry = entries.find((x) => x.slot === slot)!;
const groups = (["management", "soul"] as const).map((primary) => ({
  label: primary === "management" ? "天理" : "灵魂",
  primary,
  items: entries.filter((item) =>
    paths[item.slot].startsWith("/settings/llm/" + primary + "/"),
  ),
}));
const mainSlot = groups.find((group) => group.items.includes(entry))?.primary;
const mainLabel = entries.find(
  (item) => item.slot === (slot === "soul" ? "management" : mainSlot),
)?.label;
const mandatory = slot === mainSlot;
const image = slot === "image";
const speech = slot === "speech";
const music = slot === "music";
const fromManagement =
  slot === "soul" && useRoute().query.from === "management";
const presets = deepSeekModels(slot);
const sample = ref("");
const choices: Record<string, string[]> = music
  ? { elevenlabs: providers.elevenlabs }
  : speech
    ? {
        compatible: providers.compatible,
        openai: providers.openai,
        fish: providers.fish,
      }
    : image
      ? { compatible: providers.compatible, openai: providers.openai }
      : {
          compatible: providers.compatible,
          openai: providers.openai,
          deepseek: providers.deepseek,
          dashscope: providers.dashscope,
        };
const testToken = ref("");
const api = "/api/llm/" + slot;
type SlotState = {
  available: boolean;
  fallback?: string;
  disabled: boolean;
  configured: boolean;
};
const serviceStates = ref<Partial<Record<ModelSlot, SlotState>>>({});
const primaryMissing = computed(
  () =>
    mainSlot &&
    !mandatory &&
    serviceStates.value[mainSlot]?.configured === false,
);
async function readAvailability() {
  if (!entry) return;
  try {
    const r = await fetch("/api/setup", { cache: "no-store" });
    if (r.ok) serviceStates.value = (await r.json()).models ?? {};
  } catch {
    serviceStates.value = {};
  }
}
onMounted(readAvailability);
function slotState(key: ModelSlot) {
  const state = serviceStates.value[key];
  if (!state) return "";
  return state.disabled
    ? "已关闭"
    : state.fallback
      ? "共用"
      : state.available
        ? "可用"
        : key === "soul" || key === "management"
          ? "必填"
          : "未配置";
}

const form = ref<Config>(),
  saved = ref<Config>();
const deepSeek = computed(() => form.value?.provider === "deepseek");
function prepareForm(data: Config) {
  if (data.provider !== "deepseek") return data;
  return {
    ...data,
    model: presets.some((m) => m.id === data.model) ? data.model : "",
    effort:
      data.effort === "low" || data.effort === "max"
        ? data.effort
        : ("high" as const),
  };
}
const copied = ref<
  Pick<Config, "provider" | "url" | "hasKey"> & { copyToken: string }
>();
const busy = ref(""),
  key = ref(""),
  clear = ref(false),
  error = ref(""),
  notice = ref("");
function load(data: Config) {
  copied.value = undefined;
  saved.value = { ...data };
  form.value = prepareForm(data);
  key.value = "";
  clear.value = false;
}
async function read() {
  error.value = "";
  try {
    const res = await fetch(api, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw Error();
    load(await res.json());
  } catch {
    error.value = "读取模型配置失败。";
  }
}
if (entry) await read();
onMounted(() => {
  if (
    fromManagement &&
    saved.value &&
    !saved.value.configured &&
    !saved.value.hasKey
  )
    void copyPrimary();
});
async function copyPrimary() {
  if (
    busy.value ||
    !mainSlot ||
    (mandatory && !fromManagement) ||
    saved.value?.disabled
  )
    return;
  busy.value = "copy";
  error.value = "";
  notice.value = "";
  try {
    const response = await fetch(api + "/copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const data = await response.json();
    if (!response.ok) {
      error.value = data.error || "复制失败，请重试。";
      return;
    }
    const { copyToken, ...fields } = data;
    const { provider, url, hasKey } = fields;
    copied.value = { provider, url, hasKey, copyToken };
    form.value = prepareForm(fields);
    clear.value = false;
    key.value = "";
    models.value = [];
  } catch {
    error.value = "读取主要模型失败，请重试。";
  } finally {
    busy.value = "";
  }
}
async function toggleService() {
  if (!saved.value || busy.value || mandatory) return;
  busy.value = "switch";
  const disabled = !saved.value.disabled;
  try {
    const response = await fetch(api, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ disabled }),
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    if (copied.value) load(data);
    else saved.value = { ...data };
    void readAvailability();
    if (form.value) {
      form.value.disabled = data.disabled;
      form.value.enabled = data.enabled;
    }
    testToken.value = "";
    notice.value = disabled
      ? "已关闭，原有配置已保留。"
      : data.enabled
        ? "已恢复使用原有配置。"
        : "已开启，请配置模型或使用默认回退。";
  } catch {
    error.value = "开关保存失败，请重试。";
  } finally {
    busy.value = "";
  }
}
const protocol = computed(() => (form.value ? protocolOf(form.value) : "chat"));
const models = ref<string[]>([]);
watch(
  () =>
    [form.value?.url, form.value?.provider, key.value, clear.value].join("\n"),
  () => (models.value = []),
);
const keySource = computed(() => copied.value ?? saved.value);
const same = computed(
  () =>
    keySource.value?.hasKey &&
    keySource.value.provider === form.value?.provider &&
    keySource.value.url === form.value?.url.trim(),
);
function payload() {
  const data = form.value!;
  const keepKey = !!same.value && !key.value.trim() && !clear.value;
  const credentials = {
    key: key.value.trim(),
    keepKey,
    copyToken: keepKey ? copied.value?.copyToken : undefined,
  };
  if (deepSeek.value)
    return {
      provider: data.provider,
      model: data.model,
      ...credentials,
      thinking: data.thinking,
      effort: data.effort,
    };
  const optional = (v: unknown) => (v === "" ? null : v);
  return {
    ...data,
    temperature: optional(data.temperature),
    maxTokens: optional(data.maxTokens),
    ...credentials,
  };
}
async function discover() {
  if (busy.value || !form.value) return;
  busy.value = "models";
  error.value = "";
  notice.value = "";
  models.value = [];
  try {
    const r = await fetch(api + "/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload()),
    });
    const result = await r.json();
    if (!r.ok) {
      error.value = result.error || "读取模型列表失败。";
      return;
    }
    models.value = result.models;
    notice.value =
      "列出了 " +
      models.value.length +
      " 个模型，请选择或填写 ID 后测试实际调用。";
  } catch {
    error.value = "读取模型列表失败。";
  } finally {
    busy.value = "";
  }
}
const format = computed(() =>
  form.value ? resolveFormat(form.value) : "auto",
);
const preview = computed(() =>
  form.value ? JSON.stringify(reasoningParams(form.value)) : "",
);
function providerChanged() {
  const data = form.value!;
  copied.value = undefined;
  data.url = providers[data.provider][1];
  data.model =
    data.provider === "deepseek"
      ? presets[0].id
      : data.provider === "fish"
        ? "s3-pro"
        : "";
  if (speech) {
    data.instructions = "";
    data.audioFormat = "wav";
  }
  data.protocol = image ? "images" : "auto";
  data.thinking = null;
  data.reasoningFormat = "auto";
  data.effort = data.provider === "deepseek" ? "high" : "medium";
  key.value = "";
  clear.value = false;
}
watch(
  [form, key, clear],
  () => {
    error.value = "";
    notice.value = "";
    sample.value = "";
    testToken.value = "";
  },
  { deep: true, flush: "sync" },
);
async function submit(event: Event) {
  if (!form.value || busy.value) return;
  const test =
    (event as SubmitEvent).submitter?.getAttribute("value") === "test";
  if (test) {
    testToken.value = "";
    sample.value = "";
  }
  if (!test && !testToken.value) return;
  if (deepSeek.value && !same.value && !key.value.trim()) {
    error.value = "请填写 DeepSeek API Key。";
    return;
  }
  busy.value = test ? "test" : "save";
  notice.value = "";
  error.value = "";
  try {
    const res = await fetch(api + (test ? "/test" : ""), {
      method: test ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload(), testToken: testToken.value }),
    });
    const result = await res.json();
    if (!res.ok) {
      testToken.value = "";
      error.value = result.error || "请求失败，请检查配置。";
      return;
    }
    if (test && music && result.sample)
      sample.value = "data:audio/mpeg;base64," + result.sample;
    if (!test) {
      load(result);
      void readAvailability();
      testToken.value = "";
    } else testToken.value = result.testToken;
    notice.value =
      test && deepSeek.value
        ? "连接成功，可以保存配置。"
        : test
          ? "连接成功。" +
            ({
              responses: "Responses。",
              chat: "Chat Completions。",
              images: "图片生成已通过，未测试编辑。",
              speech: "配音合成已通过。",
              music: "配乐已生成，可以试听。",
            }[result.protocol as string] || "") +
            (["watch", "video"].includes(result.tested)
              ? "视频画面读取成功。"
              : ["audio", "hearing"].includes(result.tested)
                ? "音频输入成功。"
                : image || speech || music
                  ? ""
                  : Object.keys(result.sent || {}).length
                    ? "本次发送的思考参数为 " + JSON.stringify(result.sent)
                    : "本次未发送思考参数。")
          : "已保存，下一次请求将使用新配置。";
  } catch {
    error.value = "工作台连接失败，请重试。";
  } finally {
    busy.value = "";
  }
}
</script>
<template>
  <main class="wrap page preferences">
    <h1>设置</h1>
    <div class="settings-tabs" aria-label="设置分类">
      <RouterLink to="/settings/general" :class="{ chosen: slot === 'general' }"
        ><SlidersHorizontal />通用设置</RouterLink
      >
      <RouterLink to="/settings/llm" :class="{ chosen: !!entry }"
        ><PlugZap />LLM 设置</RouterLink
      >
      <RouterLink
        to="/settings/workshop"
        :class="{ chosen: slot === 'workshop' }"
        ><Boxes />创意工坊</RouterLink
      >
      <RouterLink
        to="/settings/checkpoints"
        :class="{ chosen: slot === 'checkpoints' }"
        ><Archive />基础能力</RouterLink
      >
    </div>
    <GeneralSettings v-if="slot === 'general'" />
    <Workshop v-else-if="slot === 'workshop'" />
    <CheckpointSettings v-else-if="slot === 'checkpoints'" />
    <div v-else class="settings-layout">
      <aside aria-label="模型配置">
        <section v-for="group in groups" :key="group.label">
          <h4>{{ group.label }}</h4>
          <RouterLink
            v-for="item in group.items"
            :key="item.slot"
            :to="paths[item.slot]"
            :class="{ chosen: item.slot === slot }"
          >
            <component :is="item.icon" /><span>{{ item.label }}</span
            ><small
              class="slot-state"
              :class="{ available: serviceStates[item.slot]?.available }"
              >{{ slotState(item.slot) }}</small
            ><ChevronRight />
          </RouterLink>
        </section>
      </aside>
      <form :id="slot" class="panel" v-if="form" @submit.prevent="submit">
        <div class="row">
          <h2>
            {{ entry.label }}
            <small>{{
              mandatory
                ? "必填"
                : slot === "audio" || slot === "video"
                  ? "预留"
                  : "选填"
            }}</small>
          </h2>
          <div class="service-state">
            <button
              v-if="!mandatory && !saved?.disabled"
              type="button"
              class="copy-model"
              :disabled="!!busy || primaryMissing"
              :title="
                primaryMissing
                  ? '请先配置并保存' + mainLabel
                  : '复制已保存的' + mainLabel + '配置，测试通过后才能保存'
              "
              @click="copyPrimary"
            >
              <Copy />{{ busy === "copy" ? "复制中…" : "复制主要模型" }}
            </button>
            <small v-if="copied">{{ testToken ? "待保存" : "待测试" }}</small>
            <small v-else>{{
              saved?.disabled
                ? "已关闭"
                : saved?.enabled
                  ? "已配置"
                  : slot === "reflex" || slot === "watch"
                    ? "未单独配置"
                    : "待配置"
            }}</small>
            <button
              v-if="!mandatory"
              type="button"
              role="switch"
              :aria-checked="!saved?.disabled"
              :aria-label="'使用' + entry.label"
              :disabled="!!busy"
              class="model-switch"
              @click="toggleService"
            >
              <span />
            </button>
          </div>
        </div>
        <section
          v-if="mandatory && (!saved?.enabled || $route.query.setup)"
          class="welcome"
        >
          <strong>开始前，请先配置天理的管理模型和灵魂的对话模型</strong>
          <p>
            天理负责环境和工具，灵魂负责角色的思考与对话。两项都需要测试通过并保存。
          </p>
          <RouterLink
            v-if="
              saved?.enabled &&
              !serviceStates[slot === 'soul' ? 'management' : 'soul']?.available
            "
            class="btn primary"
            :to="{
              path: slot === 'soul' ? paths.management : paths.soul,
              query: {
                setup: '1',
                ...(slot === 'management' && saved.provider === 'deepseek'
                  ? { from: 'management' }
                  : {}),
              },
            }"
            >{{
              slot === "management" && saved.provider === "deepseek"
                ? "沿用 DeepSeek 配置，"
                : ""
            }}继续配置{{
              slot === "soul" ? "管理模型" : "对话模型"
            }}</RouterLink
          >
          <RouterLink
            v-else-if="saved?.enabled"
            to="/characters"
            class="btn primary"
            >去通讯录</RouterLink
          >
        </section>
        <p v-if="speech && form.provider === 'fish'">
          创建角色时，会根据设定生成试听并保存参考声，另计一次音色设计费用。测试只合成「你好」，不生成角色音色。
        </p>
        <p v-else>{{ entry.info }}</p>
        <div v-if="saved?.disabled" class="welcome">
          <strong>{{ entry.label }}已关闭</strong>
          <p>
            {{
              slot === "evolution"
                ? "暂停新学习、自动编写补丁及代码返修。已安装的能力和手动切换版本仍然可用。"
                : slot === "reflex" || slot === "watch"
                  ? "此功能已暂停，不会借用其他模型。"
                  : "此模型不再接收新请求。重新打开可继续使用已保存的配置。"
            }}
          </p>
          <p v-if="error" role="alert">{{ error }}</p>
        </div>
        <fieldset v-else :disabled="!!busy">
          <small v-if="primaryMissing && mainSlot" class="full">
            要复制主要模型，请先配置并保存<RouterLink :to="paths[mainSlot]">{{
              mainLabel
            }}</RouterLink
            >。
          </small>
          <small v-if="copied" class="full copy-note" role="status">
            已从{{ mainLabel }}复制到当前表单。{{
              music
                ? "仅复制接口地址、密钥和超时，请确认该地址支持 ElevenLabs 音乐接口。"
                : speech || image
                  ? "请确认模型 ID 支持此接口。"
                  : ""
            }}{{
              testToken ? "测试已通过，可以保存。" : "请测试连接后再保存。"
            }}
          </small>
          <label
            >服务商 · Provider<select
              v-model="form.provider"
              @change="providerChanged"
            >
              <option v-for="([name], id) in choices" :value="id" :key="id">
                {{ name }}
              </option>
            </select></label
          >
          <label v-if="music"
            >音乐模型<select v-model="form.model">
              <option value="music_v2_5">Music v2.5</option>
              <option value="music_v2">Music v2</option>
            </select></label
          >
          <label v-else-if="deepSeek"
            >模型<select v-model="form.model" required>
              <option v-if="!form.model" disabled value="">请选择模型</option>
              <option v-for="m in presets" :key="m.id" :value="m.id">
                {{ m.name }}
              </option>
            </select>
            <small v-if="presets.length === 1">图像理解支持 Flash。</small>
          </label>
          <label v-else
            >模型 · Model ID<input
              required
              list="model-ids"
              v-model="form.model"
              maxlength="256"
              placeholder="服务商提供的模型 ID"
          /></label>
          <datalist id="model-ids">
            <option v-for="id in models" :key="id" :value="id" />
          </datalist>
          <label class="full" v-if="!deepSeek && !image && !speech && !music"
            >接口协议<select v-model="form.protocol">
              <option value="auto">自动选择</option>
              <option value="responses">Responses</option>
              <option value="chat">Chat Completions</option></select
            ><small
              >实际请求
              {{
                protocol === "responses" ? "/responses" : "/chat/completions"
              }}。切换协议后请重新测试。</small
            >
          </label>
          <small
            class="full"
            v-if="!deepSeek && (slot === 'video' || slot === 'watch')"
            >{{
              protocol === "responses"
                ? "通过 /files 临时上传，使用 video_read 读取画面后清理代理文件。"
                : "使用 video_url。连接本机代理时请选择 Responses。"
            }}</small
          >
          <label class="full" v-if="!deepSeek"
            >接口地址 · Base URL<input
              v-model="form.url"
              required
              type="url"
              placeholder="https://example.com/v1"
              autocomplete="off"
            /><small
              >{{
                music
                  ? "使用 /v1/music，地址填写到 /v1。"
                  : speech
                    ? form.provider === "fish"
                      ? "使用 /v1/tts，地址可填到 /v1。"
                      : "使用 /audio/speech，填写到 /v1。"
                    : image
                      ? "使用 Images 接口，填写到 /v1 即可。"
                      : "填写到 /v1，协议由上方选择。"
              }}<template v-if="form.hostGateway"
                >本机地址 localhost、127.0.0.1 和 [::1] 会自动连接到
                {{ form.hostGateway }}。</template
              ></small
            ></label
          >
          <label class="full"
            >API Key<input
              v-model="key"
              type="password"
              autocomplete="new-password"
              :required="deepSeek && !same"
              :disabled="clear"
              :placeholder="
                same && !clear
                  ? copied
                    ? '留空使用复制的密钥'
                    : '已保存，留空沿用原密钥'
                  : deepSeek
                    ? '填写 DeepSeek API Key'
                    : music
                      ? '填写 ElevenLabs API Key'
                      : '服务无需鉴权时可留空'
              "
          /></label>
          <label v-if="same && !music && !deepSeek" class="full clear"
            ><input type="checkbox" v-model="clear" @change="key = ''" />{{
              copied ? "不使用复制的密钥" : "清除已保存的密钥"
            }}</label
          >
          <small
            class="full"
            v-else-if="!deepSeek && keySource?.hasKey && !same"
            >地址或服务商已更改。如需密钥，请重新填写。</small
          >
          <div
            v-if="!deepSeek && !music && (!speech || form.provider !== 'fish')"
            class="full discovery"
          >
            <button
              type="button"
              @click="discover"
              :disabled="!form.url.trim()"
            >
              {{ busy === "models" ? "读取中…" : "获取模型列表" }}
            </button>
            <select
              aria-label="可用模型"
              v-if="models.length"
              :value="models.includes(form.model) ? form.model : ''"
              @change="form.model = ($event.target as HTMLSelectElement).value"
            >
              <option disabled value="">选择模型</option>
              <option v-for="id in models" :key="id">{{ id }}</option>
            </select>
          </div>
          <label v-if="music"
            >每段时长（秒）<input
              v-model.number="form.seconds"
              required
              type="number"
              min="10"
              max="60"
              step="1"
            /><small>10 至 60 秒。生成配乐和歌声按时长计费。</small></label
          >
          <template v-else-if="speech">
            <label v-if="form.provider !== 'fish'"
              >音频格式<select v-model="form.audioFormat">
                <option value="wav">WAV</option>
                <option value="mp3">MP3</option>
              </select></label
            >
            <label class="full" v-if="form.provider !== 'fish'"
              >配音要求（可选）<input
                v-model="form.instructions"
                maxlength="500"
                placeholder="例如，语气轻松，像在家聊天。接口不支持时留空。"
            /></label>
          </template>
          <label v-else-if="image"
            >图片尺寸<select v-model="form.size">
              <option
                v-for="size in ['1024x1536', '1024x1024', '1536x1024', 'auto']"
                :key="size"
              >
                {{ size }}
              </option>
            </select></label
          >
          <template v-else-if="slot === 'reflex'"
            ><small class="full"
              >即时反应不调用工具，也不会朗读或打断对话。</small
            ></template
          >
          <details v-else-if="deepSeek" class="full reasoning">
            <summary>高级设置 · 思考模式</summary>
            <div>
              <label
                >思考模式<select v-model="form.thinking">
                  <option :value="null">跟随模型默认值</option>
                  <option :value="true">开启</option>
                  <option :value="false">关闭</option>
                </select></label
              >
              <label v-if="form.thinking === true"
                >思考强度<select v-model="form.effort">
                  <option
                    v-for="level in deepSeekEfforts"
                    :key="level"
                    :value="level"
                  >
                    {{ { low: "低", high: "高", max: "最高" }[level] }}
                  </option>
                </select></label
              >
            </div>
          </details>
          <template v-else
            ><label
              >思考模式 · Enable Thinking<select v-model="form.thinking">
                <option :value="null">跟随模型默认值</option>
                <option :value="true">开启</option>
                <option :value="false">关闭</option>
              </select></label
            >
            <label
              >思考强度 · Effort<select
                v-model="form.effort"
                :disabled="
                  form.thinking !== true ||
                  (protocol !== 'responses' && format === 'toggle')
                "
              >
                <option v-for="effort in efforts" :key="effort" :value="effort">
                  {{ effort }}
                </option>
              </select></label
            >
            <small class="full" v-if="form.thinking == null"
              >跟随模型时不发送思考参数。选择开启后可调整强度。</small
            >
            <template v-else>
              <label class="full" v-if="protocol !== 'responses'"
                >思考参数格式<select v-model="form.reasoningFormat">
                  <option value="auto">自动识别</option>
                  <option value="openai">OpenAI · reasoning_effort</option>
                  <option value="deepseek">
                    DeepSeek · thinking.type + reasoning_effort
                  </option>
                  <option value="toggle">仅开关 · enable_thinking</option>
                  <option value="combined">
                    开关和强度 · enable_thinking + reasoning_effort
                  </option>
                </select></label
              >
              <small class="full" v-if="protocol === 'responses'"
                >Responses 通过 reasoning.effort 传递思考强度。</small
              >
              <small class="full" v-else-if="!form.thinking"
                >关闭时只发送关闭指令，保留强度设置。</small
              >
              <small class="full" v-else-if="format === 'toggle'"
                >当前只发送思考开关。如接口支持强度，请按服务商文档选择对应的参数格式。</small
              >
              <small class="full" v-else-if="format === 'deepseek'"
                >DeepSeek 将 medium 和 xhigh 都按 high 处理。</small
              >
              <small class="full" v-else
                >可用的思考强度取决于具体模型。若接口拒绝这些参数，可选择跟随模型默认值。</small
              >
              <small class="full"
                >请求参数　<code>{{ preview }}</code></small
              >
            </template>
            <label
              >温度 · Temperature<input
                v-model.number="form.temperature"
                type="number"
                min="0"
                max="2"
                step="0.01"
                placeholder="模型默认"
            /></label>
            <label
              >最大输出 Token<input
                v-model.number="form.maxTokens"
                type="number"
                min="1"
                max="1000000"
                placeholder="模型默认"
            /></label> </template
          ><label v-if="!deepSeek && slot !== 'reflex'"
            >请求超时（秒）<input
              v-model.number="form.timeout"
              required
              type="number"
              min="5"
              max="600"
          /></label>
          <p class="full" v-if="error" role="alert">{{ error }}</p>
          <p class="full" v-if="notice" role="status">{{ notice }}</p>
          <audio
            v-if="sample"
            class="full"
            controls
            :src="sample"
            aria-label="配乐试听"
          ></audio>
          <div class="actions full">
            <button type="submit" value="test">
              <PlugZap />{{
                busy === "test" ? "正在测试…" : "测试连接"
              }}</button
            ><button
              type="submit"
              value="save"
              :disabled="!testToken"
              class="primary"
            >
              <Check />{{ busy === "save" ? "正在保存…" : "保存配置" }}
            </button>
          </div>
        </fieldset>
      </form>
      <div v-else><button @click="read">重新读取</button></div>
      <p v-if="!form && error" role="alert" class="feedback">{{ error }}</p>
    </div>
  </main>
</template>
<style scoped>
.reasoning summary {
  cursor: pointer;
  color: var(--muted);
}
.reasoning > div {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 14px;
  margin-top: 12px;
}
.discovery {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.discovery select {
  flex: 1;
  min-width: 150px;
}
.preferences {
  max-width: 1020px;
}
.welcome {
  padding: 16px 18px;
  border-radius: 14px;
  background: #ffd3a611;
  border: 1px solid var(--line);
  margin: 16px 0;
}
.welcome strong {
  color: var(--accent);
}
.welcome p {
  margin: 8px 0;
  line-height: 1.65;
}
h2 small {
  font-size: 13px;
  font-weight: 400;
  color: var(--muted);
}
.settings-tabs {
  flex-wrap: wrap;
  display: flex;
  gap: 0 22px;
  border-bottom: 1px solid var(--line);
  margin: 22px 0 26px;
}
.settings-tabs a {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  padding: 12px 4px;
  color: var(--muted);
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
}
.settings-tabs .chosen {
  color: var(--accent);
  border-color: currentColor;
}
.settings-tabs a:hover {
  color: var(--accent);
}
.settings-layout {
  display: grid;
  grid-template-columns: 236px minmax(0, 1fr);
  gap: 18px 36px;
  margin-top: 0;
}
aside a,
.clear {
  display: flex;
  gap: 10px;
  align-items: center;
}
aside section:first-child h4 {
  margin-top: 4px;
}
aside a {
  border-radius: 12px;
  padding: 12px;
  color: var(--muted);
}
aside h4 {
  margin: 16px 12px 6px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 500;
}
aside section a {
  margin-left: 0;
  font-size: 14px;
}
aside a:hover {
  background: #ffffff0a;
}
aside .chosen {
  background: #ffce9d13;
  color: var(--accent);
  padding: 12px;
}
aside a svg:last-child {
  margin-left: auto;
}
.panel {
  margin: 0;
}
fieldset {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin: 18px 0 0;
}
label {
  display: grid;
  align-content: start;
  gap: 6px;
}
input,
select {
  margin: 0;
  min-width: 0;
}
.clear input {
  width: auto;
  accent-color: var(--accent);
}
.full {
  grid-column: 1/-1;
}
.actions {
  justify-content: flex-end;
  border-top: 1px solid var(--line);
  padding-top: 16px;
}
.feedback {
  grid-column: 2;
}
[role="status"] {
  color: var(--accent);
  margin: 0;
}
@media (max-width: 720px) {
  .settings-layout,
  fieldset {
    grid-template-columns: 1fr;
    gap: 16px;
  }
  aside section {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
  }
  aside h4 {
    margin: 0 6px 0 0;
  }
  aside section a {
    margin-left: 0;
    font-size: 13px;
  }
  aside section a svg {
    display: none;
  }
  aside a svg:last-child {
    display: none;
  }
  aside a,
  aside .chosen {
    padding: 8px;
  }

  aside {
    flex-wrap: wrap;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .feedback {
    grid-column: 1;
  }
  .actions button {
    padding: 10px;
  }
}
.preferences > .panel,
.settings-layout > .panel {
  padding: clamp(18px, 3vw, 32px);
  min-width: 0;
  margin: 0;
}
.preferences :deep(h2) {
  margin: 0;
  line-height: 1.45;
}
.preferences :deep(.btn),
.preferences :deep(button) {
  min-height: 38px;
  align-items: center;
}
.preferences :deep(.btn svg),
.preferences :deep(button svg),
.settings-tabs svg,
aside svg {
  width: 17px;
  height: 17px;
  flex: none;
}
.preferences :deep(input:not([type="checkbox"]):not([type="file"])),
.preferences :deep(select) {
  min-height: 42px;
  padding-block: 7px;
  line-height: 1.5;
  box-sizing: border-box;
}
.preferences :deep(.actions a) {
  font-size: 14px;
  padding: 8px 12px;
}
.settings-layout .row {
  flex-wrap: wrap;
  align-items: center;
}
.settings-layout aside a {
  min-height: 42px;
}
.settings-layout fieldset {
  align-items: start;
}
.settings-layout .row h2 small {
  margin-left: 8px;
}
@media (max-width: 620px) {
  .settings-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 12px;
  }
  .settings-tabs a {
    font-size: 14px;
    justify-content: center;
  }
}
.service-state {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.preferences .service-state .copy-model {
  font-size: 13px;
  min-height: 34px;
  padding: 5px 10px;
  gap: 6px;
}
.preferences .service-state .model-switch {
  border-radius: 30px;
  padding: 3px;
  min-height: 0;
  height: 26px;
  width: 46px;
  display: flex;
  justify-content: flex-start;
  background: #45465c;
}
.model-switch span {
  display: block;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #e3e3ee;
  transition: transform 0.16s;
}
.preferences .service-state .model-switch[aria-checked="true"] {
  background: var(--accent);
}
.model-switch[aria-checked="true"] span {
  background: #382838;
  transform: translateX(20px);
}
.slot-state {
  margin-left: auto;
  white-space: nowrap;
  font-size: 11px;
  color: var(--muted);
}
.slot-state.available {
  color: #9bd7b9;
}
.settings-layout aside a svg:last-child {
  margin-left: 0;
}
@media (max-width: 720px) {
  .slot-state {
    display: none;
  }
}
</style>
