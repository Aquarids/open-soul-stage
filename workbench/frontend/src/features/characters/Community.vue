<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import {
  UsersRound,
  Menu,
  X,
  Volume2,
  VolumeX,
  Logs,
  Settings2,
  Camera,
  Focus,
  Compass,
  MessageCircle,
  Globe2,
  MapPin,
  Pause,
  Play,
  Send,
  Plus,
  ChevronRight,
  Store,
} from "lucide-vue-next";
import MarketDialog from "../../MarketDialog.vue";
import type { Kind } from "../../marketTypes";
import { useVoice } from "./voice";
import { usePhoto } from "./photo";
import PhotoPrint from "./PhotoPrint.vue";
import RecordingButton from "./RecordingButton.vue";
import type { VideoFrameSink } from "./videoRecording";
import PublicationButton from "./PublicationButton.vue";
import ActivityTablet from "./Tablet.vue";
import CardTable from "./CardTable.vue";
import TownStage from "./TownStage.vue";
import VoiceInput from "./VoiceInput.vue";
import ActionHistory from "./ActionHistory.vue";
import { activityText } from "./dailyMotion";
import LifeStatus from "./LifeStatus.vue";
import { chatLocation, type Town } from "./community";
import { chooseSubject } from "./cameraDirector";
import { deviceZone } from "./environment";
import StorySettings from "./StorySettings.vue";
import ThinkingInterval from "./ThinkingInterval.vue";
import WorldEnvironment from "./WorldEnvironment.vue";
const broadcast = ref(true),
  players = ref<string[]>([]),
  minimized = ref(false);
const newWorld = ref("");
const market = ref<InstanceType<typeof MarketDialog>>();
const worldInstalled = computed(() =>
  town.value?.universe.packs.some(
    (p) => p.id === town.value?.universe.current.id && p.version,
  ),
);
async function imported(id: string, kind: Kind) {
  if (kind === "world") newWorld.value = id;
  await request();
}
const saveName = ref("");
const town = shallowRef<Town>(),
  selected = ref(""),
  notice = ref(""),
  pending = ref(false),
  text = ref(""),
  panel = ref("");
const cinematic = ref(false),
  autoPick = ref(false);
let heldUntil = 0;
const mode = ref<"自由视角" | "跟随居民">("自由视角"),
  inside = ref(""),
  district = ref(""),
  stage = ref<InstanceType<typeof TownStage>>();
const { takePhoto, photo } = usePhoto(
  () => stage.value?.photo(),
  () => {
    const t = town.value;
    const room = mode.value === "跟随居民" ? me.value?.room : district.value;
    return {
      title:
        interior.value?.name ??
        t?.rooms.find((r) => r.id === room)?.name ??
        viewName.value ??
        "世界",
      clock: t && { ...t.time, received: t.received },
    };
  },
  (reason) => (notice.value = reason),
);
const tabs = [
  { label: "居民", icon: UsersRound },
  { label: "镜头", icon: Camera },
  { label: "地点", icon: MapPin },
  { label: "互动", icon: MessageCircle },
  { label: "世界日志", icon: Logs },
  { label: "世界设置", icon: Settings2 },
];
const recordFrame = shallowRef<VideoFrameSink>();
const voice = useVoice("/api/community"),
  sound = ref(localStorage.getItem("townMuted") !== "1"),
  speaker = ref(""),
  caption = ref(""),
  readyAudio = ref(false);
let playback = Promise.resolve(),
  audioEpoch = 0,
  latest = 0;
function unlock() {
  if (sound.value) {
    readyAudio.value = true;
    voice.unlock();
  }
}
function cancelVoice() {
  audioEpoch++;
  voice.stop();
  speaker.value = "";
  caption.value = "";
  playback = Promise.resolve();
}
function mute() {
  sound.value = !sound.value;
  localStorage.setItem("townMuted", sound.value ? "0" : "1");
  if (!sound.value) cancelVoice();
  else unlock();
}
function playLine(e: Town["events"][number]) {
  const token = audioEpoch;
  playback = playback.then(async () => {
    if (token !== audioEpoch || !sound.value) return;
    try {
      await voice.play(e.n, () => {
        speaker.value = e.actor;
        caption.value = e.text;
      });
    } catch {
      if (token === audioEpoch)
        notice.value = "语音暂时未能播放，可在世界日志重播。";
    } finally {
      if (token === audioEpoch) {
        speaker.value = "";
        caption.value = "";
      }
    }
  });
}
function replay(e: Town["events"][number]) {
  if (!sound.value) mute();
  unlock();
  cancelVoice();
  playLine(e);
}
function key(e: KeyboardEvent) {
  if (e.key === "Escape") {
    if (!panel.value && town.value?.table) minimized.value = true;
    panel.value = panel.value && panel.value !== "菜单" ? "菜单" : "";
  }
}

const me = computed(
  () =>
    town.value?.members.find((a) => a.id === selected.value) ??
    town.value?.members[0],
);
const districts = computed(() => {
  const t = town.value;
  if (!t) return [];
  const list = t.rooms.filter(
    (r) =>
      !r.host ||
      r.host === me.value?.id ||
      !r.homeRoom ||
      r.homeRoom === "home",
  );
  return list
    .filter((r) => !t.map.doors?.[r.id])
    .flatMap((r) => [
      r,
      ...list.filter((c) => t.map.doors?.[c.id]?.district === r.id),
    ]);
});
const place = computed(() =>
  town.value?.rooms.find((a) => a.id === me.value?.room),
);
const view = computed(() =>
  mode.value === "跟随居民"
    ? place.value?.indoor && !me.value?.trip
      ? place.value.id
      : ""
    : inside.value,
);
const interior = computed(() =>
  town.value?.rooms.find((r) => r.id === view.value && r.indoor),
);
const subtitle = computed(() => {
  const t = town.value;
  if (!t) return "";
  if (caption.value) return caption.value;
  const e = [...t.events]
    .reverse()
    .find(
      (e) =>
        e.kind === "speech" &&
        t.now - e.at < 9000 * t.time.rate &&
        (e.channel === "world" || e.room === channel.value),
    );
  return e ? lineName(e) + "　" + e.text : "";
});
const bulletin = computed(() =>
  town.value?.narrative.active
    .slice()
    .reverse()
    .find(
      (e) =>
        e.scope !== "local" ||
        e.room ===
          (mode.value === "跟随居民" ? me.value?.room : district.value),
    ),
);
const secondTick = ref(performance.now());
const countdown = computed(() => {
  const v = town.value,
    e = bulletin.value;
  if (!v || !e?.countdown || !v.running) return 0;
  return Math.max(
    0,
    Math.ceil(
      (e.until -
        v.now -
        Math.max(0, secondTick.value - v.received) * (v.time.rate ?? 1)) /
        1000,
    ),
  );
});
let countdownTimer = 0;
watch(
  () => bulletin.value?.countdown,
  (on) => {
    clearInterval(countdownTimer);
    if (on)
      countdownTimer = window.setInterval(() => {
        secondTick.value = performance.now();
      }, 100);
  },
);
onBeforeUnmount(() => clearInterval(countdownTimer));
const viewName = computed(() => interior.value?.name ?? town.value?.map.title);
const worldTime = computed(() => {
  const time = town.value?.time;
  return time
    ? new Intl.DateTimeFormat("zh-CN", {
        timeZone: time.zone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(time.now)
    : "";
});
function eventTime(at: number) {
  return new Date(at).toLocaleTimeString("zh-CN", {
    timeZone: town.value?.time.zone,
    hourCycle: "h23",
  });
}
const overviewChat = computed(
  () => mode.value === "自由视角" && !interior.value,
);
const chat = computed(() =>
  town.value
    ? chatLocation(
        town.value,
        view.value,
        mode.value === "跟随居民" ? (me.value?.id ?? "") : "",
        district.value,
        me.value?.room ?? "",
      )
    : undefined,
);
const channel = computed(() => chat.value?.room?.id);
const audience = computed(() => chat.value?.audience ?? []);
const recipients = computed(() => audience.value.map((m) => m.name).join("、"));
function lineName(e: Town["events"][number]) {
  return (
    (e.channel === "world" ? "世界 · " : "") +
    e.name +
    (e.to && e.to !== "all"
      ? " → " + (e.to === "user" ? "访客" : (name(e.to) ?? "同伴"))
      : "")
  );
}
const senders = computed(() =>
  broadcast.value ? (town.value?.members ?? []) : audience.value,
);
const showChat = ref(false);
const chatLog = ref<HTMLElement>();
const recentChat = computed(
  () =>
    town.value?.events.filter(
      (e) =>
        e.kind === "speech" &&
        (broadcast.value ? e.channel === "world" : e.room === channel.value),
    ) ?? [],
);
watch([showChat, () => recentChat.value.at(-1)?.n], async () => {
  if (!showChat.value) return;
  await nextTick();
  if (chatLog.value) chatLog.value.scrollTop = chatLog.value.scrollHeight;
});
const canChat = computed(
  () => !!town.value?.ready && senders.value.some((m) => !m.asleep),
);
const chatHint = computed(() => {
  if (!town.value?.members.length) {
    if (!worldInstalled.value) return "导入世界后即可聊天";
    if (!town.value?.contacts.length) return "先在通讯录添加角色";
    return "还没有居民入住";
  }
  if (!town.value.ready) return "请先配置管理模型和对话模型";
  if (!senders.value.length) return "这里没人，可切换到世界频道";
  if (!canChat.value) return "居民正在休息";
  return broadcast.value ? "对全世界说话…" : "对" + recipients.value + "说话…";
});
function switchChannel(id: string) {
  broadcast.value = id === "@world";
  if (!broadcast.value && overviewChat.value) chooseDistrict(id);
}
function chooseDistrict(id: string) {
  free();
  broadcast.value = false;
  district.value = id;
  stage.value?.locate(id);
}
function pinDistrict() {
  if (!broadcast.value && overviewChat.value && channel.value)
    district.value = channel.value;
}
const listener = computed(
  () => audience.value.find((m) => m.id === me.value?.id) ?? audience.value[0],
);
const replyStatus = computed(() => {
  const waiting = senders.value.filter((m) => m.responding && !m.asleep);
  const error = waiting.find((m) => m.error);
  if (error) return error.name + " · " + error.error;
  if (waiting.length) return waiting.map((m) => m.name).join("、") + " 正在听…";
  return "";
});
function directCamera(id: string) {
  const t = town.value;
  if (!t?.cameraProgram || !t.members.length) return;
  const auto = id === "auto";
  const target = auto ? chooseSubject(t, selected.value, speaker.value) : id;
  if (!target) return;
  follow(target);
  cinematic.value = true;
  autoPick.value = auto;
  heldUntil = performance.now() + 4500;
}
function follow(id: string) {
  cinematic.value = false;
  broadcast.value = false;
  selected.value = id;
  mode.value = "跟随居民";
  inside.value = "";
  panel.value = "";
}
function free(room = "") {
  cinematic.value = false;
  broadcast.value = !room;
  mode.value = "自由视角";
  inside.value = room;
  district.value = "";
  panel.value = "";
}
function toggle(tab: string) {
  panel.value = panel.value === tab ? "" : tab;
}
function go(r: Town["rooms"][number]) {
  if (!me.value) return;
  const id = me.value.id;
  void request(
    r.host && r.host !== id
      ? { op: "visit", target: r.host }
      : { op: "travel", target: r.id },
  ).then((ok) => {
    if (ok) follow(id);
  });
}
watch(channel, cancelVoice, { flush: "sync" });
watch(town, (t, prev) => {
  if (!t) return;
  if (!t.universe.packs.some((p) => p.id === newWorld.value && p.version))
    newWorld.value = t.universe.packs.find((p) => p.version)?.id ?? "";
  if (prev && prev.universe.current.saveId !== t.universe.current.saveId) {
    cancelVoice();
    cinematic.value = false;
    latest = t.events.at(-1)?.n ?? 0;
    selected.value = "";
    inside.value = "";
    district.value = "";
    text.value = "";
    broadcast.value = true;
    showChat.value = false;
    mode.value = "自由视角";
    players.value = [];
    saveName.value = "";
    newWorld.value = t.universe.current.id;
    minimized.value = false;
    notice.value = "已进入「" + t.universe.current.saveName + "」";
    return;
  }
  if (!t.cameraProgram || !t.members.length) cinematic.value = false;
  if (
    cinematic.value &&
    autoPick.value &&
    performance.now() >= heldUntil &&
    !panel.value &&
    !text.value &&
    (!t.table || ["ended", "over"].includes(t.table.phase))
  ) {
    const target = chooseSubject(t, selected.value, speaker.value);
    if (target && target !== selected.value) {
      selected.value = target;
      heldUntil = performance.now() + 4500;
    }
  }
  if (inside.value && !interior.value) inside.value = "";
  for (const e of t.events) {
    if (e.n <= latest) continue;
    latest = e.n;
    if (
      !prev ||
      e.kind !== "speech" ||
      e.actor === "user" ||
      !sound.value ||
      !readyAudio.value ||
      document.hidden
    )
      continue;
    if (e.channel === "world" || e.room === channel.value) {
      if (e.interrupt) cancelVoice();
      playLine(e);
    }
  }
});
const nearby = computed(
  () =>
    town.value?.members.filter(
      (a) => a.room === me.value?.room && a.id !== me.value?.id,
    ) ?? [],
);
const contacts = computed(() =>
  town.value?.contacts.filter(
    (p) =>
      p.eligible &&
      !(
        town.value?.universe.current.entry === "native" &&
        p.branch &&
        !p.native
      ) &&
      !town.value?.members.some((m) => m.id === p.id),
  ),
);
const names: Record<string, string> = {
  stand: "起身",
  sit: "坐下",
  approach: "走近",
  drink: "喝水",
  pick_up: "拿起",
  put_down: "放回",
  toggle: "开关",
  collect: "领取",
  center: "中央",
  near: "近处",
  far: "远处",
  left: "左侧",
  right: "右侧",
  window: "窗边",
};
let timer = 0,
  seq = 0,
  closed = false;
async function request(cmd?: Record<string, unknown>) {
  if (pending.value || closed) return false;
  const serial = ++seq;
  if (cmd) {
    pending.value = true;
    notice.value = "";
  }
  try {
    const headers = { "X-User-Time-Zone": deviceZone() };
    const r = await fetch(
      "/api/community",
      cmd
        ? {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({
              id: me.value?.id,
              save: town.value?.universe.current.saveId,
              ...cmd,
            }),
          }
        : { headers, cache: "no-store" },
    );
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "无法打开世界");
    if (serial === seq && !closed)
      town.value = { ...data, received: performance.now() };
    return true;
  } catch (e) {
    if (serial === seq) notice.value = (e as Error).message;
    return false;
  } finally {
    if (cmd) pending.value = false;
  }
}
async function post(spoken?: string) {
  const t = spoken ?? text.value.trim();
  const sent = !!(
    t &&
    canChat.value &&
    (broadcast.value || (listener.value && channel.value)) &&
    (await request({
      op: "input",
      id: listener.value?.id,
      channel: broadcast.value ? "world" : "local",
      room: broadcast.value ? "@world" : channel.value,
      text: t,
    }))
  );
  if (sent && !spoken && text.value.trim() === t) text.value = "";
  return sent;
}
const crossInvite = ref(false);
const candidates = computed(() =>
  crossInvite.value ? (town.value?.members ?? []) : audience.value,
);
watch([channel, crossInvite], () => (players.value = []));
watch(panel, (value) => {
  if (value === "互动")
    crossInvite.value = broadcast.value || audience.value.length < 2;
});
watch(candidates, (list) => {
  players.value = players.value.filter((id) =>
    list.some((m) => m.id === id && !m.asleep),
  );
});
async function inviteTable(skill: string) {
  if (
    await request({
      op: "table_open",
      players: players.value,
      room: crossInvite.value ? "@world" : channel.value,
      skill,
    })
  ) {
    players.value = [];
    minimized.value = false;
    panel.value = "";
  }
}
function name(id: string) {
  return town.value?.members.find((a) => a.id === id)?.name;
}
onMounted(() => {
  if (new URLSearchParams(window.location.search).get("panel") === "settings")
    panel.value = "世界设置";
  window.addEventListener("keydown", key);
  void request();
  timer = window.setInterval(() => {
    if (!document.hidden) void request();
  }, 1250);
});
onBeforeUnmount(() => {
  window.removeEventListener("keydown", key);
  cancelVoice();
  closed = true;
  clearInterval(timer);
});
</script>
<template>
  <main
    class="world-page"
    @pointerdown.capture="unlock"
    @keydown.capture="unlock"
  >
    <PhotoPrint v-if="photo" :photo="photo" @close="photo = undefined" />
    <MarketDialog ref="market" @changed="imported" />
    <TownStage
      v-if="town"
      ref="stage"
      :quiet="!sound"
      :record-frame="recordFrame"
      :key="
        [
          view,
          interior?.code,
          town.universe.current.saveId,
          town.map.version,
          town.members.map((a) => a.id + a.name).join(','),
        ].join('/')
      "
      :town="town"
      :district="district"
      :room="view"
      :code="interior?.code ?? '@town'"
      :focus="mode === '跟随居民' ? (me?.id ?? '') : ''"
      :speaker="speaker"
      :cinematic="cinematic"
      @manual="cinematic = false"
      :lip="voice.lips.value"
      @enter="free"
      @follow="follow"
      @free="free(view)"
      @district="chooseDistrict"
      @status="notice = $event"
    />
    <div class="hud" v-if="town">
      <button @click="toggle('菜单')" aria-label="世界菜单">
        <Menu :size="18" />{{ viewName
        }}<time :title="town.time.local" aria-label="世界时间"
          >{{ worldTime
          }}{{ town.time.rate > 1 ? " · " + town.time.rate + "×" : "" }}</time
        ><i :class="{ on: town.running }"></i>
      </button>
      <button
        v-if="!worldInstalled"
        class="accent"
        @click="market?.open(['world', 'scene'])"
      >
        <Store :size="16" />从市场导入世界
      </button>
      <button @click="toggle('镜头')">
        <Focus :size="16" />{{
          cinematic
            ? "运镜 · " + me?.name
            : mode === "跟随居民"
              ? me?.name
              : mode
        }}
        <span v-if="mode === '跟随居民' && me?.life?.activity" class="doing"
          >· {{ me.life.activity.name }}　{{
            activityText(me.life.activity)
          }}</span
        >
      </button>
      <button v-if="interior" @click="free()">
        <Globe2 :size="16" />回到小镇
      </button>
      <button
        v-else
        @click="
          free();
          stage?.overview();
        "
        title="俯瞰小镇"
      >
        <Compass :size="17" />
      </button>
      <button
        type="button"
        title="制作 1080p 拍立得照片"
        aria-label="拍照"
        :disabled="!!photo"
        @click="takePhoto"
      >
        <Camera :size="17" />拍照
      </button>
      <RecordingButton
        v-model:frame="recordFrame"
        label="世界"
        :audio="voice.stream"
        :subtitle="speaker ? name(speaker) + '　' + subtitle : subtitle"
      />
      <button v-if="town.table" @click="minimized = !minimized">
        {{ minimized ? "返回牌桌" : "收起牌桌" }}
      </button>
      <ActivityTablet
        v-if="me"
        :owner="me.id"
        :name="me.name"
        :save="town.universe.current.saveId"
        scope="world"
      />
      <button @click="mute" :title="sound ? '静音' : '开启语音'">
        <component :is="sound ? Volume2 : VolumeX" :size="17" />
      </button>
    </div>
    <div
      v-if="countdown > 0 && countdown <= 10 && !panel && !town?.table"
      class="story-countdown"
    >
      {{ countdown }}
    </div>
    <details
      class="bulletin"
      v-if="bulletin && !panel && !town?.table"
      :key="bulletin.until"
    >
      <summary>
        {{
          bulletin.scope === "world"
            ? "小镇公告"
            : bulletin.scope === "cast"
              ? town?.narrative.channel
              : "附近动态"
        }}
        ·
        {{ bulletin.fact }}
      </summary>
      <p>{{ bulletin.fact }}</p>
    </details>
    <CardTable
      v-if="town?.table"
      v-show="!minimized"
      :table="town.table"
      :members="town.members"
      :pending="pending"
      @command="request"
      @minimize="minimized = true"
    />
    <div v-if="notice" class="notice" @click="notice = ''">{{ notice }}　×</div>
    <div v-if="town" class="bottom">
      <div
        v-if="showChat"
        class="recent-chat"
        ref="chatLog"
        role="log"
        aria-label="最近对话"
      >
        <small v-if="!recentChat.length">这个频道还没有对话。</small>
        <div v-for="line in recentChat" :key="line.n">
          <b>{{ line.actor === "user" ? "我" : line.name }}</b>
          <span>{{ line.text }}</span>
        </div>
      </div>
      <p v-else-if="subtitle">
        <b v-if="speaker">{{ name(speaker) }}　</b>{{ subtitle }}
      </p>
      <p v-if="replyStatus" role="status">{{ replyStatus }}</p>
      <form @submit.prevent="post()" aria-label="世界对话">
        <select
          aria-label="对话频道"
          :disabled="!town.members.length"
          :value="broadcast ? '@world' : (channel ?? '')"
          @change="switchChannel(($event.target as HTMLSelectElement).value)"
        >
          <option value="@world">世界频道</option>
          <option v-if="!channel" disabled value="">当前地点</option>
          <option
            v-for="r in overviewChat
              ? chat?.outdoor
              : chat?.room
                ? [chat.room]
                : []"
            :key="r.id"
            :value="r.id"
          >
            {{ r.name }}
          </option>
        </select>
        <input
          maxlength="300"
          v-model="text"
          @input="pinDistrict"
          :aria-label="chatHint"
          :placeholder="chatHint"
          :disabled="!canChat"
        />
        <template v-if="!town.members.length">
          <button
            v-if="!worldInstalled"
            type="button"
            class="chat-link"
            @click="market?.open(['world', 'scene'])"
          >
            导入世界
          </button>
          <RouterLink
            v-else-if="!town.contacts.length"
            to="/characters"
            class="chat-link"
            >通讯录</RouterLink
          >
          <button
            v-else
            type="button"
            class="chat-link"
            @click="panel = '居民'"
          >
            管理居民
          </button>
        </template>
        <button
          v-else-if="!broadcast && !listener"
          type="button"
          class="chat-link"
          @click="switchChannel('@world')"
        >
          世界频道
        </button>
        <template v-else>
          <VoiceInput
            :key="
              town.universe.current.saveId +
              '/' +
              (broadcast ? '@world' : channel)
            "
            :disabled="!canChat"
            :playback="!!speaker"
            :limit="300"
            :submit="post"
            @unlock="
              unlock();
              pinDistrict();
            "
            @draft="text = [text, $event].filter(Boolean).join(' ')"
          />
          <button
            type="button"
            aria-label="最近对话"
            :aria-expanded="showChat"
            @click="showChat = !showChat"
          >
            <MessageCircle :size="17" />
          </button>
          <button
            :disabled="pending || !canChat || !text.trim()"
            aria-label="发送消息"
          >
            <Send :size="17" />
          </button>
        </template>
      </form>
    </div>
    <button
      v-if="town && !panel && town.members.some((m) => m.requests.length)"
      class="bell"
      @click="panel = '居民'"
    >
      有访客敲门
    </button>
    <template v-if="town && panel">
      <div class="veil" @click="panel = ''"></div>
      <aside>
        <div class="between">
          <button class="back" @click="panel = panel === '菜单' ? '' : '菜单'">
            {{ panel === "菜单" ? "世界菜单" : "‹　" + panel }}</button><button
            @click="panel = ''"
            aria-label="关闭"
          >
            <X :size="17" />
          </button>
        </div>
        <template v-if="panel === '菜单'">
          <small
            >{{ town.universe.current.name }} ·
            {{ town.universe.current.saveName }}<br />{{ town.time?.local }} ·
            {{ town.running ? "自主活动中" : "自主活动已暂停" }}</small
          >
          <button
            class="row"
            v-for="tab in tabs"
            :key="tab.label"
            @click="panel = tab.label"
          >
            <component :is="tab.icon" :size="17" />{{ tab.label
            }}<ChevronRight class="end" :size="15" />
          </button>
          <PublicationButton :save="town.universe.current.saveId" />
          <button
            class="accent"
            :disabled="pending || (!town.running && (!me || !town.ready))"
            @click="
              town.running
                ? request({ op: 'run', on: false })
                : (panel = '世界设置')
            "
          >
            <component :is="town.running ? Pause : Play" :size="16" />{{
              town.running ? "暂停自主活动" : "开启自主活动"
            }}
          </button>
        </template>
        <template v-else-if="panel === '世界设置'">
          <strong
            >{{ town.universe.current.name }} ·
            {{ town.universe.current.saveName }}</strong
          >
          <small>{{ town.universe.current.setting }}</small>
          <small v-for="rule in town.universe.current.rules" :key="rule">{{
            rule
          }}</small>
          <StorySettings
            :town="town"
            :pending="pending"
            @apply="request"
            @browse="market?.open(['story'])"
          />
          <WorldEnvironment :world="town" @changed="request()" />
          <label
            >切换存档
            <select
              :disabled="pending || town.running"
              :value="town.universe.current.saveId"
              @change="
                request({
                  op: 'openSave',
                  saveId: Number(($event.target as HTMLSelectElement).value),
                })
              "
            >
              <option
                v-for="s in town.universe.saves"
                :key="s.id"
                :value="s.id"
              >
                {{ town.universe.packs.find((p) => p.id === s.worldId)?.name }}
                · {{ s.name }}
              </option>
            </select>
          </label>
          <button @click="market?.open(['world', 'scene'])">
            <Store :size="16" />从市场导入世界或场景
          </button>
          <details class="start-world" v-if="newWorld">
            <summary>新建世界存档</summary>
            <label
              >世界包
              <select v-model="newWorld">
                <option
                  v-for="p in town.universe.packs"
                  :key="p.id"
                  :value="p.id"
                  :disabled="!p.version"
                >
                  {{ p.name }}{{ p.version ? "" : " · 未安装" }}
                </option>
              </select>
            </label>
            <input
              v-model.trim="saveName"
              maxlength="60"
              placeholder="存档名称"
              aria-label="存档名称"
            />
            <small
              >符合世界准入规则的通讯录角色会自动入住。原生身份需单独创建。手动搬出的角色可在「居民」中重新邀请。</small
            >
            <button
              class="primary"
              :disabled="pending || town.running || !saveName"
              @click="
                request({ op: 'newSave', name: saveName, worldId: newWorld })
              "
            >
              新建并进入
            </button>
          </details>
          <small v-if="town.running">暂停自主活动后可切换或新建存档。</small>
          <strong>时间</strong>
          <label
            >世界时间倍率<select
              :value="town.time.rate"
              :disabled="pending"
              @change="
                request({
                  op: 'timeRate',
                  rate: Number(($event.target as HTMLSelectElement).value),
                })
              "
            >
              <option v-for="n in [1, 2, 5, 10, 30, 60]" :key="n" :value="n">
                {{ n }}×{{ n === 1 ? " · 正常速度" : "" }}
              </option>
            </select></label
          >
          <small
            >默认与现实同步。切换倍率保留已过去的时间。加速会让生活、睡眠和昼夜更快推进，也可能增加模型用量。</small
          >
          <strong>自主活动</strong>
          <small
            >开启后居民会自行安排活动和下次思考的时间。来信、活动结束或新的感受可以提前唤起。关闭页面后仍会调用灵魂模型并计费。暂停自主活动后，已开始的事项仍会在复核或完成时唤起角色。</small
          >
          <ThinkingInterval
            :seconds="town.period"
            :disabled="pending"
            @change="request({ op: 'period', seconds: $event })"
          />
          <small>按现实时间计算，与直播间共用。角色可以选择稍后再想。</small>
          <button
            class="accent"
            :disabled="pending || (!town.running && (!me || !town.ready))"
            @click="request({ op: 'run', on: !town.running })"
          >
            {{ town.running ? "暂停自主活动" : "开始自主活动" }}
          </button>
          <small v-if="!town.ready">请先配置天理与灵魂模型</small>
          <RouterLink to="/settings/workshop">管理小镇与场景包</RouterLink>
        </template>
        <template v-else-if="panel === '镜头'">
          <button
            class="row"
            @click="
              free();
              stage?.overview();
            "
          >
            <Compass :size="16" />俯瞰小镇
          </button>
          <button class="row" @click="free(view)">自由视角</button>
          <small
            >拖动画面移动，右键拖动旋转，滚轮缩放。也可用 WASD
            移动。点击住宅进入室内。</small
          >
          <label
            >跟随居民<select
              :value="mode === '跟随居民' && !cinematic ? me?.id : ''"
              @change="follow(($event.target as HTMLSelectElement).value)"
            >
              <option value="" disabled>选择居民</option>
              <option v-for="a in town.members" :key="a.id" :value="a.id">
                {{ a.name }}
              </option>
            </select></label
          >
          <template v-if="town.cameraProgram">
            <label
              >运镜跟随<select
                :disabled="!town.members.length"
                :value="cinematic ? (autoPick ? 'auto' : me?.id) : ''"
                @change="
                  directCamera(($event.target as HTMLSelectElement).value)
                "
              >
                <option value="" disabled>选择跟随对象</option>
                <option value="auto">自动选角</option>
                <option v-for="a in town.members" :key="a.id" :value="a.id">
                  {{ a.name }}
                </option>
              </select></label
            >
            <small
              >自动选角优先跟随发言或行动中的居民。拖动旋转或滚轮缩放可接管镜头。</small
            >
          </template>
        </template>
        <template v-else-if="panel === '世界日志'">
          <div class="item" v-for="e in [...town.events].reverse()" :key="e.n">
            <small
              >{{
                e.channel === "world"
                  ? "世界频道"
                  : town.rooms.find((r) => r.id === e.room)?.name
              }}
              · {{ eventTime(e.at) }}</small
            >
            <div>
              <b>{{ lineName(e) }}</b>　{{ e.text }}
              <button
                v-if="e.kind === 'speech' && e.actor !== 'user'"
                @click="replay(e)"
                title="重播"
              >
                <Volume2 :size="14" />
              </button>
            </div>
          </div>
          <small v-if="!town.events.length">世界还没有动态</small>
        </template>
        <template v-else>
          <button
            v-if="panel === '互动'"
            @click="market?.open(['skill', 'asset'])"
          >
            <Store :size="16" />从市场导入技能或素材
          </button>
          <button
            v-if="panel === '地点'"
            @click="market?.open(['scene', 'world'])"
          >
            <Store :size="16" />从市场导入场景
          </button>
          <div
            v-if="panel === '互动' && !town.table"
            v-for="game in town.tableSkills"
            :key="game.id"
            class="item"
          >
            <b>{{ game.name }}</b> ·
            {{ crossInvite ? "世界频道" : (chat?.room?.name ?? "请选择地点") }}
            <button @click="crossInvite = !crossInvite">
              {{ crossInvite ? "仅限本地" : "跨地点邀请" }}
            </button>
            <p>选择两位居民。每人独立决定是否参加，叫分和出牌在本地运行。</p>
            <label v-for="a in candidates" :key="a.id"
              >{{ a.name }}{{ a.asleep ? " · 正在休息" : ""
              }}<input
                type="checkbox"
                v-model="players"
                :value="a.id"
                :disabled="
                  a.asleep || (players.length >= 2 && !players.includes(a.id))
                "
                style="width: auto"
            /></label>
            <small v-if="candidates.filter((a) => !a.asleep).length < 2"
              >需要两位醒着的居民，可切到世界频道跨地点邀请。</small
            >
            <button
              class="accent"
              :disabled="pending || players.length !== 2"
              @click="inviteTable(game.id)"
            >
              邀请入座 · {{ players.length }}/2
            </button>
          </div>
          <label v-if="me"
            >居民<select
              :value="me.id"
              @change="selected = ($event.target as HTMLSelectElement).value"
            >
              <option v-for="a in town.members" :key="a.id" :value="a.id">
                {{ a.name }} ·
                {{ town.rooms.find((r) => r.id === a.room)?.name }}
              </option>
            </select></label
          >
          <template v-if="panel === '居民'">
            <template v-if="me">
              <button class="row" @click="follow(me.id)">
                <Camera :size="16" />跟随 {{ me.name }}
              </button>
              <small>{{
                me.error ||
                (me.trip
                  ? "正在途中"
                  : me.asleep
                    ? "正在休息"
                    : me.busy
                      ? "思考中"
                      : (me.life?.activity?.name ?? place?.name))
              }}</small>
              <LifeStatus
                v-if="me.life"
                :key="me.id"
                :life="me.life"
                :due="
                  town.running && !me.asleep && !me.busy && !me.trip
                    ? (me.due - town.now) / town.time.rate
                    : undefined
                "
              />
              <PublicationButton
                :actor="me.id"
                :save="town.universe.current.saveId"
              />
              <ActionHistory
                :key="town.universe.current.saveId + me.id"
                :actor="me.id"
                :save="town.universe.current.saveId"
                :zone="town.time.zone"
              />
              <label
                v-if="
                  town.contacts.find((c) => c.id === me?.id)?.solid &&
                  town.contacts.find((c) => c.id === me?.id)?.model
                "
                >居民形象<select
                  :value="town.contacts.find((c) => c.id === me?.id)?.form"
                  @change="
                    request({
                      op: 'representation',
                      form: ($event.target as HTMLSelectElement).value,
                    })
                  "
                >
                  <option value="2d">Live2D</option>
                  <option value="3d">3D</option>
                </select></label
              >
              <RouterLink :to="'/characters/' + me.id + '/chat'"
                >单独聊天</RouterLink
              >
              <div v-for="a in town.members" :key="a.id">
                <div v-for="q in a.requests" :key="q.from" class="item">
                  {{ name(q.from) }}想去{{ a.name }}家
                  <button
                    @click="request({ id: a.id, op: 'accept', target: q.from })"
                  >
                    欢迎</button
                  ><button
                    @click="
                      request({ id: a.id, op: 'decline', target: q.from })
                    "
                  >
                    婉拒
                  </button>
                </div>
              </div>
              <button @click="request({ op: 'leave' })">搬出世界</button>
            </template>
            <button
              v-for="p in contacts"
              :key="p.id"
              class="row"
              @click="
                request({
                  op: 'join',
                  id: p.id,
                  createNative: town.universe.current.entry === 'native',
                })
              "
            >
              <Plus :size="15" />{{ p.name }} ·
              {{
                town.universe.current.entry === "native" && !p.native
                  ? "创建独立原生身份"
                  : p.joinIssue
                    ? "重试入住 · " + p.joinIssue
                    : "入住"
              }}</button
            ><RouterLink to="/characters">打开通讯录</RouterLink>
          </template>
          <template v-else-if="panel === '地点'">
            <div
              v-for="r in districts"
              :class="{ 'indoor-place': town.map.doors?.[r.id] }"
              :key="r.id"
              class="between"
            >
              <button
                :title="r.description"
                @click="r.indoor ? free(r.id) : chooseDistrict(r.id)"
              >
                {{ r.name }}
              </button>
              <button
                v-if="me"
                :disabled="r.id === me.room || !!me.trip"
                @click="go(r)"
              >
                {{
                  r.id === me.room
                    ? "当前"
                    : r.host && r.host !== me.id
                      ? "串门"
                      : "前往"
                }}
              </button>
            </div>
            <div class="actions" v-if="me">
              <button
                v-for="s in me.stations"
                :key="s"
                @click="
                  request({ op: 'walk', target: s });
                  follow(me.id);
                "
              >
                {{ names[s] || s }}
              </button>
            </div>
          </template>
          <template v-else-if="me">
            <button @click="follow(me.id)">跟随 {{ me.name }}</button>
            <div class="actions">
              <button
                v-for="(title, id) in {
                  smile: '微笑',
                  wink: '眨眼',
                  cute: '卖萌',
                  hush: '嘘',
                  jump: '跳跃',
                }"
                :key="id"
                @click="
                  request({ op: 'wait', gesture: id });
                  follow(me.id);
                "
              >
                {{ title }}
              </button>
            </div>
            <p>
              同场 · {{ nearby.map((a) => a.name).join("、") || "只有自己" }}
            </p>
            <div v-for="item in me.inventory" :key="item.id" class="actions">
              <span
                >{{ item.name
                }}<small v-if="item.remaining != null">
                  · 剩余 {{ Math.round(item.remaining * 10000) / 100 }}%</small
                ><small v-if="item.stage">
                  · {{ item.stage === "ready" ? "已完成" : "制作中" }}</small
                ><small v-if="item.condition"
                  >　{{ item.condition }}</small
                ></span
              >
              <button
                v-for="a in nearby"
                :key="a.id"
                @click="
                  request({
                    op: 'give',
                    item: item.name,
                    itemId: item.id,
                    target: a.id,
                  })
                "
              >
                送给{{ a.name }}
              </button>
            </div>
            <div v-for="o in me.objects" :key="o.uid" class="item">
              <b>{{ o.style?.name ?? o.name }}</b>
              <small v-if="o.placed?.length"
                >　上面有{{ o.placed.map((p) => p.name).join("、") }}</small
              >
              <small>{{
                o.owner
                  ? name(o.owner) + "使用中"
                  : o.offer || (o.amount != null ? o.amount + " ml" : "")
              }}</small>
              <div class="actions">
                <button
                  v-if="o.activity"
                  :disabled="
                    !!me.trip || me.life?.activity?.name === o.activity.title
                  "
                  @click="
                    request({ op: 'activity', target: 'facility:' + o.uid })
                  "
                >
                  {{ o.activity.title }}
                </button>
                <button
                  v-for="op in o.actions"
                  :key="op"
                  @click="request({ op: 'use', operation: op, target: o.uid })"
                >
                  {{ op === "toggle" ? (o.on ? "关灯" : "开灯") : names[op] }}
                </button>
              </div>
            </div>
          </template>
          <small v-else>请先添加居民</small></template
        >
      </aside></template
    >
  </main>
</template>
<style scoped>
.indoor-place {
  margin-left: 16px;
  padding-left: 14px;
  border-left: 1px solid #ffffff32;
}
.indoor-place button {
  font-size: 13px;
}
.indoor-place button:first-child {
  color: #d2d5ef;
}
.world-page {
  flex: 1 0 0;
  min-height: 320px;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  margin: 0;
  padding: 0;
  max-width: none;
}
button,
input,
select {
  color: inherit;
  background-color: #ffffff0a;
  border: 1px solid var(--line);
  border-radius: 12px;
  font: inherit;
  padding: 9px 13px;
  cursor: pointer;
}
button {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  justify-content: center;
}
button:hover {
  background: #ffffff19;
}
button:disabled {
  cursor: default;
  opacity: 0.48;
}
.hud,
.between,
form,
.actions,
label {
  display: flex;
  align-items: center;
  gap: 8px;
}
.hud {
  position: absolute;
  left: 18px;
  top: 16px;
  flex-wrap: wrap;
  right: 10px;
  pointer-events: none;
}
.hud button,
.bell,
.bottom p,
form,
.notice {
  pointer-events: auto;
  border-radius: 24px;
  background: #14172ce8;
  border: 1px solid #ffffff32;
  box-shadow: 0 4px 15px #12162b26;
}
.hud button {
  min-height: 42px;
}
.hud time {
  font-variant-numeric: tabular-nums;
  color: var(--accent);
}
.hud i {
  height: 7px;
  width: 7px;
  border-radius: 50%;
  background: #c9bba5;
}
.hud i.on {
  background: #8de1bb;
}
.story-countdown {
  position: absolute;
  right: 6%;
  top: 18%;
  width: 1.8em;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  z-index: 3;
  border-radius: 50%;
  font:
    italic clamp(42px, 6vw, 85px) Georgia,
    serif;
  color: #fff2c5;
  background: #101731aa;
  border: 1px solid #ffd7a0aa;
  text-shadow: 0 0 13px #ffc677;
  pointer-events: none;
}
.bulletin {
  position: absolute;
  z-index: 2;
  top: 72px;
  left: 14px;
  max-width: min(320px, calc(100% - 28px));
  background: #14162ae8;
  border: 1px solid var(--line);
  border-radius: 13px;
  padding: 8px 13px;
  font-size: 13px;
}
.bulletin summary {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  color: var(--accent);
}
.bulletin p {
  margin: 8px 0 2px;
  line-height: 1.65;
}
@media (max-width: 700px) {
  .bulletin {
    top: 116px;
  }
}
.veil {
  z-index: 4;
  position: absolute;
  inset: 0;
  background: #090b1620;
}
aside {
  z-index: 5;
  position: absolute;
  inset: 14px auto auto 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: calc(100% - 28px);
  width: min(342px, calc(100% - 28px));
  background: #14162af7;
  padding: 17px;
  border-radius: 21px;
  overflow: auto;
  border: 1px solid var(--line);
  box-shadow: 0 14px 40px #11132b42;
}
.start-world {
  padding: 10px 12px;
  border-radius: 12px;
  background: #ffffff08;
  border: 1px solid var(--line);
}
.start-world summary {
  cursor: pointer;
}
.start-world > :not(summary) {
  margin-top: 12px;
  display: flex;
  width: 100%;
}
aside > * {
  flex-shrink: 0;
}
.between,
label {
  justify-content: space-between;
}
select {
  max-width: 75%;
}
small {
  color: var(--muted);
}
.back {
  font: 600 21px var(--serif);
  padding: 0;
  border: none;
  background: none;
}
.row {
  justify-content: flex-start;
  padding: 13px;
}
.end {
  margin-left: auto;
}
.doing {
  color: var(--accent);
  white-space: nowrap;
  max-width: 16em;
  overflow: hidden;
  text-overflow: ellipsis;
}
@media (max-width: 640px) {
  .doing {
    display: none;
  }
}
button.accent,
button.primary {
  color: #242139;
  background: var(--accent);
}
button:is(.accent, .primary):enabled:hover {
  background: #ffe4c8;
}
.item {
  border-top: 1px solid var(--line);
  padding: 10px 0;
  overflow-wrap: anywhere;
}
.actions {
  flex-wrap: wrap;
  margin-top: 7px;
}
a,
b,
.back {
  color: var(--accent);
}
.bottom {
  position: absolute;
  bottom: 14px;
  width: min(580px, 90%);
  left: 50%;
  transform: translateX(-50%);
}
.bottom p {
  position: relative;
  padding: 10px 17px;
  max-height: 22vh;
  overflow: auto;
}
input {
  width: 100%;
  border: none;
  background: none;
  cursor: text;
}
form select {
  max-width: 35%;
  color: var(--accent);
  border: 0;
  border-radius: 18px;
  margin-left: 5px;
  width: auto;
  padding: 6px 30px 6px 10px;
  background-position: right 8px center;
}
form select option {
  background: #1b1a30;
}
form input {
  min-width: 0;
  flex: 1;
  padding-inline: 8px;
}
form button {
  border-radius: 50%;
  margin-right: 5px;
  padding: 10px;
}
form .chat-link {
  border-radius: 20px;
  margin-right: 6px;
  padding: 8px 12px;
  white-space: nowrap;
  color: var(--accent);
}
@media (max-width: 500px) {
  .bottom form {
    gap: 2px;
  }
  .bottom form select {
    max-width: 29%;
    font-size: 12px;
    padding-left: 4px;
    padding-right: 22px;
    background-position: right 4px center;
  }
  .bottom form button {
    padding: 7px;
    margin-right: 2px;
  }
  .bottom form input {
    padding-inline: 3px;
  }
}
.recent-chat {
  max-height: min(32vh, 320px);
  margin-bottom: 8px;
  padding: 12px 16px;
  overflow-y: auto;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: #14172cef;
  overflow-wrap: anywhere;
}
.recent-chat div + div {
  margin-top: 8px;
}
.recent-chat b {
  margin-right: 10px;
}
@media (max-width: 540px) {
  .bottom {
    width: calc(100% - 16px);
  }
  form {
    gap: 2px;
  }
  form select {
    max-width: 32%;
  }
  form button {
    padding: 8px;
  }
}
.bell,
.notice {
  position: absolute;
  right: 15px;
  top: 72px;
  padding: 10px 16px;
}
.notice {
  z-index: 8;
  color: #ffd2c4;
  cursor: pointer;
}
</style>
