<script setup lang="ts">
import {
  computed,
  ref,
  shallowRef,
  watch,
  onMounted,
  onBeforeUnmount,
} from "vue";
import {
  Radio,
  Brain,
  ScanLine,
  Focus,
  Clapperboard,
  MapPin,
  RotateCcw,
  FlaskConical,
  Maximize2,
  Send,
  Play,
  Square,
  Volume2,
  VolumeX,
  Store,
  Video,
  MessageCircle,
  Megaphone,
  Gift,
  Star,
} from "lucide-vue-next";
import TownStage from "./TownStage.vue";
import ThinkingInterval from "./ThinkingInterval.vue";
import RecordingButton from "./RecordingButton.vue";
import StorySettings from "./StorySettings.vue";
import Residents from "./Residents.vue";
import { useVoice } from "./voice";
import VoiceInput from "./VoiceInput.vue";
const microphone = ref<InstanceType<typeof VoiceInput>>();
import { useLiveCamera } from "./liveCamera";
import { liveOverlay } from "./liveOverlay";
import { deviceZone } from "./environment";
import type { Town } from "./community";
import {
  liveRequest,
  renderTitles,
  broadcast,
  type Line,
  type Session,
  type ViewerEvent,
} from "./liveOutput";
import MarketDialog from "../../MarketDialog.vue";
const state = shallowRef<Session>({ active: false, ready: false }),
  town = shallowRef<Town>();
const live = ref(true),
  ids = ref<string[]>([]),
  seconds = ref(5),
  halfLife = ref(30),
  talk = ref(true),
  stage = ref<InstanceType<typeof TownStage>>(),
  pending = ref(false),
  error = ref(""),
  source = ref(""),
  market = ref<InstanceType<typeof MarketDialog>>();
const hostText = ref(""),
  announcementDraft = ref<string>();
const announcement = computed({
  get: () => announcementDraft.value ?? state.value.announcement ?? "",
  set: (text: string) => {
    announcementDraft.value = text;
  },
});
const credentials = ref({ appId: "", key: "", secret: "", code: "" });
const address = ref(""),
  key = ref(""),
  pushing = ref(false);
const form = ref({
  name: "海鸥",
  type: "chat",
  text: "",
  gift: "小花",
  value: 1,
  quantity: 1,
});
const clip = ref<InstanceType<typeof RecordingButton>>();
const canvas = ref<HTMLCanvasElement>(),
  voice = useVoice("/api/live");
const current = shallowRef<Line>(),
  clock = ref(0),
  loaded = ref(false);
const performers = shallowRef<InstanceType<typeof Residents>>();
const overlay = liveOverlay();
const switching = ref(false);
let worldRevision = 0;
const active = computed(() => state.value.active),
  preview = computed(() =>
    ids.value.filter((id) => town.value?.members.some((m) => m.id === id)),
  );
watch(
  () => preview.value.length,
  (count) => {
    if (!count) void clip.value?.stop();
  },
);
const scene = computed(() => {
  const t = town.value;
  if (!t) return;
  return {
    ...t,
    contacts: t.contacts.filter((c) => ids.value.includes(c.id)),
    members: t.members
      .filter((m) => ids.value.includes(m.id))
      .map((m) =>
        m.id === current.value?.actorId && current.value.gesture
          ? { ...m, gesture: { id: current.value.gesture, at: clock.value } }
          : m,
      ),
  };
});
const onAir = computed(
  () => state.value.playing?.actorId ?? current.value?.actorId ?? "",
);
const {
  cameraMode,
  follow,
  focus,
  target,
  place,
  locations,
  locationText,
  district,
  room,
  stageKey,
  cinematic,
  chooseMode,
  pin,
  visit,
} = useLiveCamera(scene, onAir);
const cameraModes = [
  { id: "free", label: "自由视角", icon: ScanLine },
  { id: "follow", label: "角色跟随", icon: Focus },
  { id: "cinematic", label: "运镜跟随", icon: Video },
  { id: "auto", label: "自动导播", icon: Clapperboard },
] as const;
function resetView(id = place.value?.id ?? "") {
  if (id && scene.value?.map.places[id]) stage.value?.locate(id);
  else stage.value?.overview();
}
function gotoPlace(id: string) {
  const oldKey = stageKey.value;
  visit(id);
  if (cameraMode.value === "free" && oldKey === stageKey.value) resetView(id);
}
const visible = computed(
  () =>
    scene.value?.members.filter((m) =>
      place.value?.indoor
        ? !m.trip && m.room === place.value.id
        : !!m.trip || !!scene.value?.map.places[m.room],
    ) ?? [],
);
const hostNames = computed(() =>
  (scene.value?.members.map((m) => m.name) ?? []).sort((a, b) =>
    a.localeCompare(b, "zh-CN"),
  ),
);
const previous = shallowRef<Session>();
const results = computed(() =>
  active.value ? state.value : (previous.value ?? state.value),
);
const list = computed(() => [...(results.value.log ?? [])].reverse());
const mode = computed(() => (live.value ? "broadcast" : "simulation"));
const session = () => state.value.id;
const canControl = computed(() => !active.value || source.value === session());
const canStart = computed(
  () =>
    state.value.ready &&
    preview.value.length > 0 &&
    (live.value || !!state.value.adapter),
);
const interactive = computed(
  () =>
    !live.value ||
    (!!state.value.linked && state.value.connection === "已连接"),
);
const linking = ref(false);
const mediaAvailable =
  typeof MediaRecorder !== "undefined" &&
  MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus");
let closed = false,
  timer = 0,
  refresh = 0,
  stopBroadcast: ReturnType<typeof broadcast> | undefined,
  playing = "",
  serial = 0,
  received = 0,
  init = false;
function message(e: unknown) {
  return e instanceof Error ? e.message : "连接失败";
}
async function request(op?: string, extra: Record<string, unknown> = {}) {
  const seq = ++serial;
  const result = await liveRequest(
    op ? { op, session: session(), ...extra } : undefined,
  );
  if (closed) {
    if (op === "start" && result.id)
      void liveRequest({ op: "stop", session: result.id }).catch(() => {});
    return;
  }
  if (op === "start" && result.id) source.value = result.id;
  if (seq < received && (!op || op === "pulse" || op === "ack")) return;
  received = Math.max(received, seq);
  if (state.value.active && !result.active) {
    previous.value = state.value;
    microphone.value?.cancel();
  }
  state.value = result;
  if (result.active) {
    live.value = result.mode === "broadcast";
    ids.value = result.hosts ?? [];
    if (result.linked || !live.value) {
      seconds.value = result.seconds ?? 5;
      halfLife.value = result.halfLife ?? 30;
    }
  }
  if (!result.pushing && stopBroadcast && !pushing.value) {
    stopBroadcast();
    stopBroadcast = undefined;
  }
  if (!result.playing && playing) {
    playing = "";
    voice.stop();
    current.value = undefined;
  }
  if (result.playing && source.value === result.id) void speak(result.playing);
}
async function speak(line: Line) {
  const id = session(),
    ticket = id + "-" + line.n;
  if (playing === ticket) return;
  voice.stop();
  playing = ticket;
  const until = performance.now() + 5000;
  while (
    !closed &&
    playing === ticket &&
    !loaded.value &&
    performance.now() < until
  )
    await new Promise((ok) => setTimeout(ok, 70));
  if (closed || playing !== ticket) return;
  const start = () => {
    if (playing !== ticket) return;
    const t = town.value;
    clock.value = t
      ? t.now + (performance.now() - t.received) * t.time.rate
      : 0;
    current.value = line;
  };
  let heard = false;
  if (
    talk.value &&
    town.value?.contacts.find((c) => c.id === line.actorId)?.voice
  ) {
    try {
      await voice.play(
        line.n,
        () => {
          heard = true;
          start();
        },
        "?session=" + id,
      );
    } catch {
      if (playing === ticket) error.value = "配音未就绪，本条使用字幕。";
    }
  }
  if (playing !== ticket || closed) return;
  if (!heard) {
    start();
    await new Promise((r) =>
      setTimeout(
        r,
        Math.max(2200, Math.min(9000, (line.text?.length ?? 0) * 165)),
      ),
    );
  }
  if (playing !== ticket || closed) return;
  current.value = undefined;
  try {
    await request("ack", { n: line.n });
  } catch (e) {
    playing = "";
    error.value = message(e);
  }
}
async function updateTown(command?: Record<string, unknown>) {
  const revision = ++worldRevision;
  const headers = { "X-User-Time-Zone": deviceZone() };
  const r = await fetch(
    "/api/community",
    command === undefined
      ? { headers, cache: "no-store" }
      : {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            ...command,
            save: town.value?.universe.current.saveId,
          }),
        },
  );
  const t = await r.json();
  if (closed || revision !== worldRevision) return;
  if (!r.ok) throw Error(t.error || "读取世界失败");
  town.value = { ...t, received: performance.now() };
  if (!init && !active.value) ids.value = town.value!.members.map((m) => m.id);
  init = true;
  refresh = performance.now() + 1600;
}
async function setWorld(command: Record<string, unknown>) {
  if (switching.value || !town.value) return;
  switching.value = true;
  error.value = "";
  try {
    await updateTown(command);
  } catch (e) {
    error.value = message(e);
  } finally {
    switching.value = false;
  }
}
async function poll() {
  if (closed) return;
  try {
    await request(
      active.value && source.value === session() ? "pulse" : undefined,
    );
    if (!switching.value && performance.now() >= refresh) await updateTown();
  } catch (e) {
    error.value = message(e);
  } finally {
    if (!closed) timer = window.setTimeout(poll, active.value ? 550 : 1800);
  }
}
async function run(task: () => Promise<void>) {
  if (pending.value) return false;
  error.value = "";
  pending.value = true;
  try {
    await task();
    return true;
  } catch (e) {
    error.value = message(e);
    return false;
  } finally {
    pending.value = false;
  }
}
async function openStudio() {
  if (!active.value)
    await request("start", {
      mode: mode.value,
      hosts: preview.value,
      seconds: seconds.value,
      halfLife: halfLife.value,
    });
  if (closed || !session() || !canControl.value)
    throw Error("导播会话已变化，请重试。");
}
function start() {
  voice.unlock();
  void run(openStudio);
}
async function toggleLink() {
  if (linking.value || !canControl.value) return;
  linking.value = true;
  const opened = !active.value;
  error.value = "";
  voice.unlock();
  try {
    if (state.value.linked) {
      await request("disconnect");
      return;
    }
    await openStudio();
    await request("connect", {
      seconds: seconds.value,
      halfLife: halfLife.value,
      credentials: state.value.projectConfigured
        ? { code: credentials.value.code }
        : credentials.value,
    });
  } catch (e) {
    error.value = message(e);
    if (
      opened &&
      active.value &&
      canControl.value &&
      !state.value.pushing &&
      !pushing.value
    )
      await request("stop").catch(() => {});
  } finally {
    credentials.value.secret = "";
    credentials.value.code = "";
    linking.value = false;
  }
}
function stop() {
  microphone.value?.cancel();
  stopBroadcast?.();
  stopBroadcast = undefined;
  voice.stop();
  void run(async () => {
    await request("stop");
    source.value = "";
  });
}
async function sendHost(spoken?: string) {
  const text = spoken ?? hostText.value.trim();
  if (!text || !canControl.value || pushing.value || linking.value)
    return false;
  voice.unlock();
  return run(async () => {
    await openStudio();
    await request("host", { text });
    if (!spoken && hostText.value.trim() === text) hostText.value = "";
  });
}
function saveAnnouncement(text: string) {
  void run(async () => {
    await request("announcement", { text: text.trim() });
    announcementDraft.value = undefined;
  });
}
function test(messages: object[]) {
  void run(async () => {
    await request("test", { messages });
    form.value.text = "";
  });
}
function burst() {
  const first = town.value?.members.find((m) => m.id === preview.value[0]);
  test([
    { name: "白桃", type: "chat", text: "下午好！" },
    { name: "小帆", type: "chat", text: "你们在哪儿？" },
    { name: "微风", type: "gift", gift: "小花", quantity: 1, value: 1 },
    { name: "微风", type: "gift", gift: "小花", quantity: 2, value: 1 },
    { name: "蓝莓", type: "gift", gift: "烟花", quantity: 1, value: 50 },
    {
      name: "海鸥",
      type: "sc",
      value: 30,
      text: "@" + first?.name + " 今天我顺利毕业啦！",
    },
  ]);
}
function summarize(e: ViewerEvent) {
  return (
    e.name + " · " + (e.type === "gift" ? e.gift + " × " + e.quantity : e.text)
  );
}
function draw(ctx: CanvasRenderingContext2D) {
  loaded.value = true;
  const bottom = overlay.draw(
    ctx,
    hostNames.value,
    session() ?? "",
    state.value.feed ?? [],
    interactive.value,
    state.value.announcement ?? "",
  );
  renderTitles(ctx, current.value, bottom, interactive.value);
}
watch(
  () => [stageKey.value, focus.value, district.value].join(":"),
  () => {
    loaded.value = false;
  },
  { flush: "sync" },
);
async function togglePush() {
  if (pushing.value || !canControl.value) return;
  const opened = !active.value;
  pushing.value = true;
  error.value = "";
  let id: string | undefined;
  try {
    if (stopBroadcast || state.value.pushing) {
      await stopBroadcast?.(true);
      stopBroadcast = undefined;
      await request("unpush");
      return;
    }
    if (!canvas.value || !key.value || !address.value || !live.value) return;
    const stream = voice.stream();
    await openStudio();
    id = session()!;
    await request("push", { address: address.value, key: key.value });
    if (closed || session() !== id || !canvas.value) return;
    if (!state.value.pushing) throw Error("推流启动失败，请检查直播设置。");
    stopBroadcast = broadcast(canvas.value, stream, id, () => {
      error.value = "视频传输中断，请检查上传带宽。";
      stopBroadcast = undefined;
      if (session() === id) void request("unpush").catch(() => {});
    });
  } catch (e) {
    error.value = message(e);
    if (id && session() === id) {
      if (opened && !state.value.linked && !linking.value)
        await request("stop").catch(() => {});
      else await request("unpush").catch(() => {});
    }
  } finally {
    key.value = "";
    pushing.value = false;
  }
}
watch(talk, (on) => {
  if (on) voice.unlock();
  else voice.stop();
});
function leave() {
  if (closed) return;
  closed = true;
  clearTimeout(timer);
  stopBroadcast?.();
  voice.stop();
  if (session() && session() === source.value)
    void fetch("/api/live", {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "stop", session: session() }),
    }).catch(() => {});
}
onMounted(() => {
  void poll();
  window.addEventListener("pagehide", leave);
});
onBeforeUnmount(() => {
  window.removeEventListener("pagehide", leave);
  leave();
});
</script>
<template>
  <main class="studio">
    <MarketDialog ref="market" @changed="request()" />
    <div class="top">
      <div>
        <h1>直播间</h1>
        <span class="state" :class="{ on: live ? state.pushing : active }"
          ><i />{{
            live
              ? state.pushing
                ? "正在推流"
                : active
                  ? "导播中 · 未推流"
                  : "未推流"
              : active
                ? "试演中"
                : "本地预览"
          }}</span
        >
        <span v-if="live" class="state" :class="{ on: interactive }"
          ><i />弹幕{{ state.connection || "未接入" }}</span
        >
      </div>
      <div>
        <RecordingButton
          ref="clip"
          label="直播间"
          :audio="voice.stream"
          :canvas="canvas"
          :disabled="!preview.length || !loaded || !canControl"
        />
        <button v-if="active" :disabled="pending || !canControl" @click="stop">
          <Square />{{
            !live
              ? "结束试演"
              : state.pushing
                ? "结束导播并停止推流"
                : "结束导播"
          }}
        </button>
        <button
          v-else
          :class="{ primary: !live }"
          :disabled="pending || pushing || linking || !canStart"
          @click="start"
        >
          <Play />{{ pending ? "正在准备…" : live ? "仅启动导播" : "开始试演" }}
        </button>
      </div>
    </div>
    <p role="alert" class="problem" v-if="error || state.notice">
      {{ error || state.notice }}
    </p>
    <p v-if="active && session() !== source" class="problem">
      另一个页面正在导播，请在原页面结束导播后再试。
    </p>
    <div class="layout">
      <div class="left">
        <section class="view" @wheel.capture="overlay.wheel($event, canvas)">
          <Residents
            v-if="scene && preview.length"
            ref="performers"
            preload
            :members="visible"
            :contacts="scene.contacts"
            :places="place?.indoor ? undefined : scene.map.places"
            :focus="focus"
            :wind="(scene.nature?.wind ?? 1) * (place?.indoor ? 0.24 : 1)"
            :speaker="current?.actorId || ''"
            :lip="voice.lips.value"
            @status="error = $event"
          />
          <TownStage
            v-if="scene && preview.length && canvas && performers"
            ref="stage"
            :performers="performers"
            :key="stageKey"
            :town="scene"
            :room="room"
            :code="place?.indoor ? place.code : '@town'"
            :focus="focus"
            :cinematic="cinematic"
            :directing="cameraMode === 'auto'"
            :on-air="onAir"
            :district="district"
            @manual="pin(focus)"
            @free="chooseMode('free')"
            @enter="gotoPlace"
            @district="gotoPlace"
            @follow="pin"
            :speaker="current?.actorId || ''"
            :lip="voice.lips.value"
            :monitor="canvas"
            quiet
            @mix="draw"
            @status="error = $event"
          />
          <canvas
            v-show="preview.length"
            class="screen"
            ref="canvas"
            width="1920"
            height="1080"
            aria-label="直播画面"
          />
          <p v-if="!preview.length">选择参播角色以预览画面</p>
          <small v-else-if="!loaded" class="loading">正在准备镜头…</small>
        </section>
        <section class="director" aria-label="直播镜头">
          <div class="camera-modes" role="group" aria-label="镜头模式">
            <template v-for="item in cameraModes" :key="item.id">
              <button
                v-if="item.id !== 'cinematic' || scene?.cameraProgram"
                :aria-pressed="cameraMode === item.id"
                :disabled="!preview.length || !canControl"
                @click="chooseMode(item.id)"
              >
                <component :is="item.icon" />{{ item.label }}
              </button>
            </template>
          </div>
          <div class="director-controls">
            <div class="target">
              <template v-if="cameraMode === 'free'">
                <select
                  aria-label="自由视角地点"
                  :value="place?.id ?? ''"
                  :disabled="!canControl || !preview.length"
                  @change="
                    gotoPlace(($event.target as HTMLSelectElement).value)
                  "
                >
                  <option value="">{{ scene?.map.title || "小镇" }}全景</option>
                  <option v-for="r in locations" :key="r.id" :value="r.id">
                    {{ r.name }}
                  </option>
                </select>
                <button
                  @click="resetView()"
                  :disabled="!canControl || !preview.length"
                  title="重置视角"
                  aria-label="重置视角"
                >
                  <RotateCcw />
                </button>
              </template>
              <span v-else-if="cameraMode === 'auto'" class="subject">
                <i />{{ target?.name || "等待参播角色" }}
              </span>
              <select
                v-else
                v-model="follow"
                aria-label="跟随对象"
                :disabled="!canControl || !preview.length"
              >
                <option value="">跟随发言者</option>
                <option v-for="m in scene?.members" :key="m.id" :value="m.id">
                  {{ m.name }}
                </option>
              </select>
            </div>
            <div class="tools">
              <button
                class="thinking"
                role="switch"
                aria-label="自主思考"
                :aria-checked="!!town?.running"
                :disabled="
                  switching ||
                  !town ||
                  (!town.running && (!town.ready || !town.members.length))
                "
                title="与世界自主活动同步。开启后，参播角色在空闲时也能主动说话，关闭页面后世界仍会消耗模型额度。"
                @click="setWorld({ op: 'run', on: !town?.running })"
              >
                <Brain />自主思考<span class="toggle" />
              </button>
              <button :aria-pressed="talk" @click="talk = !talk">
                <Volume2 v-if="talk" /><VolumeX v-else />配音
              </button>
              <button
                :disabled="!preview.length"
                @click="canvas?.requestFullscreen()"
              >
                <Maximize2 />纯净画面
              </button>
            </div>
          </div>
          <div class="camera-info" v-if="preview.length">
            <MapPin /><span>{{ locationText }}</span
            ><span class="resolution">1080p</span>
          </div>
          <small class="camera-tip" v-if="cameraMode === 'free'"
            >拖动平移，右键拖动旋转，滚轮缩放。点击角色可跟随。</small
          >
          <small class="camera-tip" v-if="cameraMode === 'auto'"
            >发言时切到说话的人，停顿时切回同框或跟拍正在行动的角色。</small
          >
        </section>
        <form class="host-chat" @submit.prevent="sendHost()">
          <div class="host-input">
            <label for="host-speech">主播</label>
            <input
              id="host-speech"
              v-model="hostText"
              maxlength="80"
              autocomplete="off"
              placeholder="对全体说话，@名字 可点名"
              :disabled="!canControl"
            />
            <VoiceInput
              ref="microphone"
              live
              :key="mode + '/' + preview.join(',')"
              :disabled="!canControl || (!active && !canStart)"
              :playback="!!voice.playing.value"
              :limit="80"
              :submit="sendHost"
              @unlock="voice.unlock()"
              @draft="hostText = [hostText, $event].filter(Boolean).join(' ')"
            />
            <button
              class="primary"
              type="submit"
              :disabled="
                hostText.length > 80 ||
                !hostText.trim() ||
                !canControl ||
                pending ||
                pushing ||
                linking ||
                (!active && !canStart)
              "
            >
              <Send />{{ active ? "发送" : "导播并发送" }}
            </button>
          </div>
          <small>
            {{
              active
                ? "发言显示在「直播消息」中，麦克风只发送转写文字。"
                : "发送时启动本地导播，不会自动推流。语音转成文字发送。"
            }}
            <span v-if="state.hostPending"
              >排队中 {{ state.hostPending }} 条</span
            >
          </small>
        </form>
        <section class="box log">
          <div class="rowTitle">
            <h2>导播记录</h2>
            <small
              >{{ results.stats?.received ?? 0 }} 条输入 ·
              {{ results.stats?.chosen ?? 0 }} 条入选 ·
              {{ results.stats?.expired ?? 0 }} 条过期 ·
              {{ results.stats?.merged ?? 0 }} 条合并</small
            >
          </div>
          <p
            v-if="
              results.stats &&
              (results.stats.duplicate ||
                results.stats.unknown ||
                results.stats.overflow ||
                results.errors)
            "
          >
            重复 {{ results.stats.duplicate }} · 点名未匹配
            {{ results.stats.unknown }} · 队列超限
            {{ results.stats.overflow }} · 模型失败 {{ results.errors }}
          </p>
          <p v-if="state.thinking" class="accent">
            正在思考　{{ summarize(state.thinking) }}
          </p>
          <p v-if="!list.length && !state.thinking" class="empty">
            {{
              interactive
                ? "入选的弹幕、礼物和角色回应会显示在这里。"
                : "主播发言和角色的回应会显示在这里。"
            }}
          </p>
          <article v-for="line in list" :key="line.n">
            <div class="entry">
              <span class="badge" :class="line.event.type">{{
                {
                  chat: "弹幕",
                  gift: "礼物",
                  sc: "SC",
                  idle: "主动",
                  host: "主播",
                }[line.event.type]
              }}</span>{{
                line.event.type === "host"
                  ? line.event.text
                  : summarize(line.event)
              }}<small v-if="line.event.value">¥{{ line.event.value }}</small
              ><small v-if="line.event.boost">送礼加权</small
              ><time>{{ new Date(line.at).toLocaleTimeString() }}</time>
            </div>
            <p>
              <strong>{{ line.actor || line.status }}</strong> {{ line.text }}
            </p>
          </article>
        </section>
      </div>
      <aside>
        <section class="box">
          <div class="choices">
            <button
              :disabled="active || pending || linking || pushing"
              :aria-pressed="live"
              @click="live = true"
            >
              <Radio />画面直播
            </button>
            <button
              :disabled="active || pending || linking || pushing"
              :aria-pressed="!live"
              @click="live = false"
            >
              <FlaskConical />模拟试演
            </button>
          </div>
          <div v-if="!live && !state.adapter" class="install">
            <p>模拟 B 站事件需要启用「B 站直播互动」。</p>
            <button @click="market?.open(['skill'])">
              <Store />从创意工坊安装
            </button>
          </div>
          <p v-if="!state.ready">请先在设置中配置对话模型和管理模型。</p>
          <h2>参播角色</h2>
          <div class="hostlist">
            <label v-for="m in town?.members" :key="m.id"
              ><input
                type="checkbox"
                :value="m.id"
                v-model="ids"
                :disabled="active || pending || pushing || linking"
              />{{ m.name }}<small v-if="m.asleep">睡眠中</small></label
            ><RouterLink v-if="!town?.members.length" to="/world"
              >去世界添加角色</RouterLink
            >
          </div>
          <ThinkingInterval
            v-if="town"
            :seconds="town.period"
            :disabled="switching"
            @change="setWorld({ op: 'period', seconds: $event })"
          />
          <p>
            与世界共用，按现实时间计算。开启「自主思考」后，直播间空闲时角色可以主动发言。离开直播页后世界仍会调用模型。
          </p>
          <p v-if="!live">
            试演会调用真实模型和已开启的配音。仅在本机预览，不会公开推流。
          </p>
        </section>
        <StorySettings
          v-if="town"
          :town="town"
          :pending="switching || !canControl"
          @apply="setWorld"
          @browse="market?.open(['story'])"
        />
        <details class="box announcement">
          <summary>
            <Megaphone />直播公告<small>{{
              state.announcement ? "已显示" : "未设置"
            }}</small>
          </summary>
          <form @submit.prevent="saveAnnouncement(announcement)">
            <textarea
              v-model="announcement"
              rows="3"
              aria-label="直播公告"
              placeholder="写下今天的主题、开播时间或互动说明"
              maxlength="72"
              :disabled="pending || !canControl"
            />
            <small
              >保存后显示在直播消息上方，未接入弹幕时也会显示。可手动分成 4
              行。</small
            >
            <div class="announcement-actions">
              <small>{{ announcement.length }} / 72</small>
              <button
                type="button"
                :disabled="pending || !canControl || !state.announcement"
                @click="saveAnnouncement('')"
              >
                撤下
              </button>
              <button
                class="primary"
                :disabled="
                  pending ||
                  !canControl ||
                  !announcement.trim() ||
                  announcement.trim() === state.announcement
                "
              >
                保存并显示
              </button>
            </div>
          </form>
        </details>
        <section class="box" v-if="!live">
          <div class="rowTitle">
            <h2>模拟观众</h2>
            <button
              :disabled="!active || pending || session() !== source"
              @click="burst"
            >
              模拟一波互动
            </button>
          </div>
          <form @submit.prevent="test([{ ...form }])">
            <div class="choices">
              <button
                type="button"
                v-for="(s, i) in ['弹幕', '礼物', 'SC']"
                :key="s"
                :aria-pressed="form.type === ['chat', 'gift', 'sc'][i]"
                @click="form.type = ['chat', 'gift', 'sc'][i]"
              >
                <component :is="[MessageCircle, Gift, Star][i]" />{{ s }}
              </button>
            </div>
            <input
              required
              maxlength="32"
              v-model.trim="form.name"
              aria-label="观众昵称"
              placeholder="观众昵称"
            />
            <input
              v-if="form.type !== 'gift'"
              required
              v-model.trim="form.text"
              maxlength="200"
              placeholder="发一条消息，可用 @ 点名"
              aria-label="模拟发言"
            />
            <template v-else>
              <input
                v-model.trim="form.gift"
                maxlength="30"
                required
                placeholder="礼物名"
                aria-label="礼物名"
              />
              <label
                >数量<input
                  v-model.number="form.quantity"
                  type="number"
                  min="1"
                  max="9999"
                  required
              /></label>
            </template>
            <label v-if="form.type !== 'chat'"
              >{{ form.type === "sc" ? "留言金额" : "礼物单价" }}（元）<input
                v-model.number="form.value"
                type="number"
                min="0.1"
                max="99999"
                step="0.1"
                required
            /></label>
            <button
              class="primary"
              :disabled="!active || pending || session() !== source"
            >
              <Send />发送到模拟直播间
            </button>
          </form>
        </section>
        <template v-else>
          <section class="box">
            <h2>B 站画面推流</h2>
            <p>
              有推流码时，填写 B
              站的推流地址和串流密钥即可公开推流，请保持本页在前台。
            </p>
            <p v-if="!state.pushing">
              没有推流码？点「仅启动导播」，打开「纯净画面」，用 B
              站直播姬捕捉窗口和声音，在直播姬中开播。
            </p>
            <form @submit.prevent="togglePush">
              <template v-if="!state.pushing">
                <input
                  required
                  :disabled="pushing"
                  v-model.trim="address"
                  placeholder="RTMP / RTMPS 推流地址"
                  aria-label="推流地址"
                  autocomplete="off"
                />
                <input
                  required
                  :disabled="pushing"
                  v-model.trim="key"
                  type="password"
                  autocomplete="new-password"
                  placeholder="串流密钥"
                  aria-label="串流密钥"
                />
              </template>
              <button
                :class="{ primary: !state.pushing }"
                :disabled="
                  !canControl ||
                  pushing ||
                  pending ||
                  (!active && linking) ||
                  (!state.pushing &&
                    (!canStart ||
                      !loaded ||
                      !mediaAvailable ||
                      !address ||
                      !key))
                "
              >
                <Video />{{
                  state.pushing
                    ? "停止推流"
                    : pushing
                      ? "正在准备…"
                      : "开始公开推流"
                }}
              </button>
            </form>
            <p v-if="!mediaAvailable">
              当前浏览器不支持内置编码，可用 OBS 采集纯净画面和应用声音。
            </p>
            <p v-else-if="!town?.running">自主思考已关闭，角色不会主动发言。</p>
          </section>
        </template>
        <details
          class="box audience"
          v-if="live || state.adapter"
          :key="mode"
          :open="!live"
        >
          <summary>
            弹幕互动
            <small>{{ state.connection || (live ? "可选" : "试演") }}</small>
          </summary>
          <div v-if="!state.adapter" class="install">
            <p>只有接收弹幕、送礼和 SC 时才需要「B 站直播互动」。</p>
            <button @click="market?.open(['skill'])">
              <Store />从创意工坊安装
            </button>
          </div>
          <template v-else>
            <template v-if="live">
              <p>
                可在推流前后单独连接，断开弹幕不影响推流。入选消息会发给对话模型。
              </p>
              <form @submit.prevent="toggleLink">
                <template v-if="!state.linked">
                  <p v-if="state.projectConfigured">
                    本机已配置开放平台项目，请填写主播身份码。
                  </p>
                  <template v-else>
                    <p>
                      纯本地直连需要自己获批的开放平台项目。开发密钥仅用于本次连接，请勿分享。
                    </p>
                    <input
                      required
                      :disabled="linking"
                      autocomplete="off"
                      v-model.trim="credentials.appId"
                      placeholder="项目 App ID"
                      aria-label="项目 ID"
                    />
                    <input
                      required
                      :disabled="linking"
                      autocomplete="off"
                      v-model.trim="credentials.key"
                      placeholder="Access Key ID"
                      aria-label="Access Key ID"
                    />
                    <input
                      required
                      :disabled="linking"
                      type="password"
                      autocomplete="new-password"
                      v-model.trim="credentials.secret"
                      placeholder="Access Key Secret"
                      aria-label="开发密钥"
                    />
                  </template>
                  <label
                    >主播身份码
                    <a
                      target="_blank"
                      rel="noopener noreferrer"
                      href="https://play-live.bilibili.com/"
                      >去获取 ↗</a
                    ></label
                  >
                  <input
                    required
                    :disabled="linking"
                    type="password"
                    autocomplete="new-password"
                    v-model.trim="credentials.code"
                    placeholder="主播身份码"
                    aria-label="主播身份码"
                  />
                </template>
                <button
                  :disabled="
                    linking ||
                    state.connecting ||
                    !canControl ||
                    !canStart ||
                    pending ||
                    (!active && pushing)
                  "
                >
                  <Radio />{{
                    linking ? "处理中…" : state.linked ? "断开弹幕" : "连接弹幕"
                  }}
                </button>
              </form>
            </template>
            <div class="settings">
              <label
                >弹幕窗口（秒）<input
                  type="number"
                  v-model.number="seconds"
                  :disabled="
                    (active && (!live || !!state.linked)) || pending || linking
                  "
                  min="1"
                  max="120"
              /></label>
              <label
                >权重半衰期（分钟）<input
                  type="number"
                  v-model.number="halfLife"
                  :disabled="
                    (active && (!live || !!state.linked)) || pending || linking
                  "
                  min="1"
                  max="1440"
              /></label>
            </div>
            <p>
              每个窗口最多选一条弹幕，未选中或忙时过期。SC
              优先，礼物按总价值排序。用 @名字 或昵称点名，其他消息发给全体。
            </p>
            <div class="counts">
              <span>弹幕 {{ state.chats ?? 0 }}</span
              ><span>优先队列 {{ state.urgent ?? 0 }}</span
              ><span
                >剩余
                {{ Math.ceil((state.remaining ?? seconds * 1000) / 1000) }}
                秒</span
              >
            </div>
          </template>
        </details>
      </aside>
    </div>
  </main>
</template>
<style scoped>
.studio {
  width: min(1480px, 95%);
  margin: 24px auto 60px;
}
.top,
.top > div,
.tools,
.choices,
.counts,
.rowTitle,
.hostlist,
.entry,
.state {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.top,
.rowTitle,
.counts {
  justify-content: space-between;
}
.top {
  margin-bottom: 18px;
}
.state,
.counts {
  font-size: 13px;
  color: #b7b6cc;
}
.state i {
  width: 8px;
  height: 8px;
  background: #797c9e;
  border-radius: 50%;
}
.on i {
  background: #75deb9;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(320px, 30%, 412px);
  align-items: start;
  gap: 20px;
}
.left,
aside,
form,
.inputs {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.view {
  position: relative;
  aspect-ratio: 16/9;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: #0a0d20;
  display: grid;
  place-items: center;
}
.screen {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.loading {
  position: absolute;
  z-index: 2;
  background: #14162bd4;
  padding: 8px 14px;
  border-radius: 14px;
}
.screen:fullscreen {
  pointer-events: auto;
  object-fit: contain;
  background: #000;
}
.left {
  grid-template-columns: minmax(0, 1fr);
}
.director {
  container-type: inline-size;
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}
.camera-modes {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 4px;
  padding: 4px;
  background: #101226;
  border: 1px solid var(--line);
  border-radius: 15px;
}
.camera-modes button {
  min-width: 0;
  gap: 7px;
  background: transparent;
  border-color: transparent;
  white-space: nowrap;
  color: var(--muted);
  padding: 9px 4px;
  border-radius: 11px;
}
.camera-modes button:hover {
  background: #ffffff0a;
  color: var(--text);
}
.camera-modes button[aria-pressed="true"] {
  color: var(--accent);
  background: #373141;
  border-color: #ffcea430;
}
.director-controls {
  display: grid;
  align-items: center;
  gap: 10px;
  grid-template-columns: minmax(0, 1fr) auto;
}
.target,
.subject,
.camera-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.target select {
  min-width: 0;
  width: 100%;
  font-size: 14px;
  padding-right: 38px;
  text-overflow: ellipsis;
}
.target button {
  flex: none;
}
.subject {
  font-size: 14px;
  overflow-wrap: anywhere;
  padding: 9px 12px;
}
.subject i {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: #75deb9;
}
.camera-info,
.camera-tip {
  font-size: 13px;
  line-height: 1.5;
  color: var(--muted);
  padding-inline: 3px;
}
.camera-info {
  flex-wrap: wrap;
  row-gap: 3px;
}
.camera-info svg {
  width: 15px;
  height: 15px;
  flex: none;
}
.camera-info span {
  overflow-wrap: anywhere;
}
.resolution {
  white-space: nowrap;
}
.resolution::before {
  content: "·";
  margin-right: 8px;
}
.camera-tip {
  margin-top: -5px;
}
.tools {
  gap: 8px;
}
.tools button {
  white-space: nowrap;
}
@container (max-width:610px) {
  .director-controls {
    grid-template-columns: minmax(0, 1fr);
  }
  .tools {
    display: grid;
    grid-template-columns: 1.32fr 0.85fr 1.15fr;
    gap: 6px;
  }
  .tools button {
    min-width: 0;
    padding: 9px 4px;
    gap: 5px;
    font-size: 13px;
  }
}
@container (max-width:415px) {
  .camera-modes button {
    font-size: 12px;
    gap: 3px;
    flex-direction: column;
    padding: 7px 0;
  }
  .tools button {
    font-size: 12px;
  }
  .tools button svg {
    display: none;
  }
}
.toggle {
  display: inline-flex;
  align-items: center;
  width: 30px;
  height: 17px;
  padding: 3px;
  border-radius: 12px;
  background: #565875;
}
.toggle::after {
  content: "";
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #fff;
}
.thinking[aria-checked="true"] .toggle {
  background: var(--accent);
}
.thinking[aria-checked="true"] .toggle::after {
  transform: translateX(13px);
  background: #392234;
}
button,
select,
input {
  padding: 9px 12px;
}
button {
  font-size: 14px;
}
.box {
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--panel);
  padding: 18px;
}
h2 {
  font-size: 16px;
  margin: 0;
}
.box > h2 {
  margin-top: 18px;
}
.box > h2:first-child {
  margin: 0;
}
p {
  margin: 12px 0 0;
  line-height: 1.65;
  font-size: 13px;
}
.audience summary {
  cursor: pointer;
  font-size: 16px;
  font-weight: 600;
}
.audience summary small {
  float: right;
  color: var(--accent);
  font-weight: 400;
}
.audience .settings {
  margin-top: 16px;
}
.install {
  display: grid;
  gap: 10px;
}
.choices {
  gap: 6px;
  flex-wrap: nowrap;
}
.choices button {
  flex: 1;
  white-space: nowrap;
}
.choices button:disabled[aria-pressed="true"] {
  opacity: 1;
}
.hostlist {
  margin: 10px 0 16px;
}
.hostlist label {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  max-width: 100%;
}
.hostlist input[type="checkbox"] {
  width: 16px;
  height: 16px;
  padding: 0;
  flex: none;
}
input[type="checkbox"] {
  accent-color: var(--accent);
}
.settings {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.settings label,
form label {
  display: grid;
  gap: 6px;
  color: var(--muted);
  font-size: 13px;
}
input:not([type="checkbox"]) {
  width: 100%;
  min-width: 0;
  font-size: 14px;
}
.counts {
  border-top: 1px solid var(--line);
  margin-top: 14px;
  padding-top: 12px;
}
.rowTitle button {
  padding: 5px 9px;
  font-size: 13px;
}
form,
.inputs {
  margin-top: 14px;
  gap: 10px;
}
.host-chat {
  margin: 0;
  gap: 7px;
}
.host-input,
.announcement summary,
.announcement-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.host-input {
  padding: 6px 6px 6px 16px;
  border: 1px solid var(--line);
  background: #121427;
  border-radius: 16px;
}
.host-input label,
.host-input button {
  flex: none;
}
.host-input label {
  color: #ffce70;
  font-size: 14px;
  font-weight: 600;
}
.host-input input:not([type="checkbox"]) {
  flex: 1;
  min-width: 0;
  border: none;
  padding: 6px 2px;
  background: transparent;
}
.host-chat small,
.announcement small {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.55;
}
.host-chat small {
  padding: 0 4px;
}
.host-chat small span {
  color: var(--accent);
}
.announcement summary {
  font-weight: 600;
  cursor: pointer;
}
.announcement summary::-webkit-details-marker {
  display: none;
}
.announcement summary svg {
  color: var(--accent);
}
.announcement summary small {
  margin-left: auto;
  font-weight: 400;
}
.announcement summary::after {
  content: "";
  height: 7px;
  width: 7px;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(45deg) translateY(-2px);
  margin-right: 3px;
}
.announcement[open] summary::after {
  transform: rotate(225deg) translateY(-2px);
}
.announcement textarea {
  resize: vertical;
  width: 100%;
  min-height: 90px;
  color: inherit;
  font: inherit;
  font-size: 14px;
  line-height: 1.6;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #121427;
}
.announcement-actions {
  flex-wrap: wrap;
  gap: 8px;
}
.announcement-actions small {
  margin-right: auto;
}
.announcement-actions button {
  font-size: 13px;
  padding: 8px 10px;
}
.badge.host {
  color: #34210d;
  background: #ffce70;
}
@media (max-width: 480px) {
  .host-input {
    padding-left: 9px;
    gap: 6px;
  }
  .host-input button {
    padding: 9px 10px;
    font-size: 13px;
  }
  .host-input button svg {
    display: none;
  }
}
.log {
  max-height: 410px;
  overflow: auto;
}
article {
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
  overflow-wrap: anywhere;
}
article:last-child {
  border: 0;
}
.entry {
  gap: 8px;
  color: var(--muted);
  font-size: 13px;
}
time {
  margin-left: auto;
  font-size: 12px;
}
.badge {
  padding: 1px 7px;
  border-radius: 6px;
  background: #42496b;
  color: white;
}
.gift {
  background: #10605d;
}
.sc {
  background: #94436b;
}
strong,
.accent,
a {
  color: var(--accent);
}
article p {
  color: #fff1df;
  font-size: 15px;
}
.empty {
  padding: 26px 0;
}
.problem {
  margin: 0 0 14px;
  color: #ffb8b2;
}
@media (max-width: 850px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .studio {
    width: 94%;
  }
  .box {
    padding: 14px;
  }
  .top h1 {
    font-size: 27px;
  }
}
</style>
