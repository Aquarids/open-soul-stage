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
  Gift,
  Star,
} from "lucide-vue-next";
import TownStage from "./TownStage.vue";
import Residents from "./Residents.vue";
import { useVoice } from "./voice";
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
  follow = ref(""),
  cinematic = ref(false),
  pending = ref(false),
  error = ref(""),
  source = ref(""),
  market = ref<InstanceType<typeof MarketDialog>>();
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
const canvas = ref<HTMLCanvasElement>(),
  voice = useVoice("/api/live");
const current = shallowRef<Line>(),
  clock = ref(0),
  directed = ref(""),
  loaded = ref("");
const performers = shallowRef<InstanceType<typeof Residents>>();
const overlay = liveOverlay();
const switching = ref(false);
let worldRevision = 0;
const active = computed(() => state.value.active),
  preview = computed(() =>
    ids.value.filter((id) => town.value?.members.some((m) => m.id === id)),
  );
const focus = computed(
  () =>
    follow.value ||
    (preview.value.includes(directed.value) ? directed.value : "") ||
    preview.value[0] ||
    "",
);
const place = computed(() => {
  const m = town.value?.members.find((m) => m.id === focus.value);
  return !m?.trip ? town.value?.rooms.find((r) => r.id === m?.room) : undefined;
});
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
    !live.value || (state.value.linked && state.value.connection === "已连接"),
);
const linking = ref(false);
const mediaAvailable =
  typeof MediaRecorder !== "undefined" &&
  MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus");
let closed = false,
  timer = 0,
  refresh = 0,
  recording: ReturnType<typeof broadcast> | undefined,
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
  if (state.value.active && !result.active) previous.value = state.value;
  state.value = result;
  if (result.active) {
    live.value = result.mode === "broadcast";
    ids.value = result.hosts ?? [];
    if (result.linked || !live.value) {
      seconds.value = result.seconds ?? 5;
      halfLife.value = result.halfLife ?? 30;
    }
  }
  if (!result.pushing && recording && !pushing.value) {
    recording();
    recording = undefined;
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
  directed.value = line.actorId ?? "";
  const until = performance.now() + 5000;
  while (
    !closed &&
    playing === ticket &&
    loaded.value !== focus.value &&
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
async function updateTown(on?: boolean) {
  const revision = ++worldRevision;
  const headers = { "X-User-Time-Zone": deviceZone() };
  const r = await fetch(
    "/api/community",
    on === undefined
      ? { headers, cache: "no-store" }
      : {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            op: "run",
            on,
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
async function toggleThinking() {
  if (switching.value || !town.value) return;
  switching.value = true;
  error.value = "";
  try {
    await updateTown(!town.value.running);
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
  if (pending.value) return;
  error.value = "";
  pending.value = true;
  try {
    await task();
  } catch (e) {
    error.value = message(e);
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
  recording?.();
  recording = undefined;
  voice.stop();
  void run(async () => {
    await request("stop");
    source.value = "";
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
  loaded.value = focus.value;
  const bottom = interactive.value
    ? overlay.draw(
        ctx,
        hostNames.value,
        session() ?? "",
        state.value.feed ?? [],
      )
    : 0;
  renderTitles(ctx, current.value, bottom);
}
watch(
  () => [focus.value, place.value?.id].join(":"),
  () => {
    loaded.value = "";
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
    if (recording || state.value.pushing) {
      await recording?.(true);
      recording = undefined;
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
    recording = broadcast(canvas.value, stream, id, () => {
      error.value = "视频传输中断，请检查上传带宽。";
      recording = undefined;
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
watch(ids, () => {
  if (!ids.value.includes(follow.value)) follow.value = "";
});
function leave() {
  if (closed) return;
  closed = true;
  clearTimeout(timer);
  recording?.();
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
      <button v-if="active" :disabled="pending || !canControl" @click="stop">
        <Square />{{
          !live ? "结束试演" : state.pushing ? "结束导播并停止推流" : "结束导播"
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
    <p role="alert" class="problem" v-if="error || state.notice">
      {{ error || state.notice }}
    </p>
    <p v-if="active && session() !== source" class="problem">
      另一个页面正在导播，请在原页面结束导播后再试。
    </p>
    <div class="layout">
      <div class="left">
        <section
          class="view"
          @wheel.capture="interactive && overlay.wheel($event, canvas)"
        >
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
            :performers="performers"
            :key="
              [
                scene.universe.current.saveId,
                scene.map.version,
                place?.indoor ? place.id : 'street',
              ].join('/')
            "
            :town="scene"
            :room="place?.indoor ? place.id : ''"
            :code="place?.indoor ? place.code : '@town'"
            :focus="focus"
            :cinematic="cinematic && !!scene.cameraProgram"
            @manual="cinematic = false"
            district=""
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
        <div class="tools">
          <select v-model="follow" aria-label="跟随镜头">
            <option value="">跟随发言者</option>
            <option v-for="m in scene?.members" :key="m.id" :value="m.id">
              {{ m.name }}
            </option>
          </select>
          <small>{{ place?.name }} · 1080p</small>
          <button
            v-if="town?.cameraProgram"
            class="thinking"
            role="switch"
            :aria-checked="cinematic"
            title="随角色的动作与发言自动调整构图"
            @click="cinematic = !cinematic"
          >
            <Video />运镜跟随<span class="toggle" />
          </button>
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
            @click="toggleThinking"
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
                : "角色自主发言后，台词会显示在这里。"
            }}
          </p>
          <article v-for="line in list" :key="line.n">
            <div class="entry">
              <span class="badge" :class="line.event.type">{{
                { chat: "弹幕", gift: "礼物", sc: "SC", idle: "主动" }[
                  line.event.type
                ]
              }}</span>{{ summarize(line.event)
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
          <p>
            开启「自主思考」后，角色会按世界节奏自主活动和发言，离开直播页后世界仍会调用模型。
          </p>
          <p v-if="!live">
            试演会调用真实模型和已开启的配音。仅在本机预览，不会公开推流。
          </p>
        </section>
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
              只需直播中心的推流地址和串流密钥。无需弹幕授权或额外录屏，请保持本页在前台。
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
.tools small {
  flex: 1;
}
.tools select {
  max-width: 45%;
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
  .tools {
    gap: 6px;
  }
  .tools button {
    font-size: 12px;
    padding: 8px;
  }
  .top h1 {
    font-size: 27px;
  }
}
</style>
