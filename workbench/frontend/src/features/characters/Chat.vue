<script setup lang="ts">
import WorldSwitch from "./WorldSwitch.vue";
import VoiceInput from "./VoiceInput.vue";
import MarketDialog from "../../MarketDialog.vue";
import { defineAsyncComponent } from "vue";
const SpatialStage = defineAsyncComponent(() => import("./SpatialStage.vue"));
import ActivityBoard, { type ActivityState } from "./ActivityBoard.vue";
import ActionBar, { type BarAction, type MenuButton } from "./ActionBar.vue";
import LearningPanel from "./LearningPanel.vue";
import { GraduationCap } from "lucide-vue-next";
import SceneEditor from "./SceneEditor.vue";
import {
  computed,
  ref,
  shallowRef,
  nextTick,
  onMounted,
  onBeforeUnmount,
  watch,
} from "vue";
import { useRoute } from "vue-router";
import {
  Moon,
  Sun,
  Send,
  Volume2,
  VolumeX,
  Pause,
  MessageCircle,
  ChevronRight,
  X,
  Camera,
  Video,
  Square,
  CloudMoon,
  BedDouble,
  BrainCircuit,
  MapPin,
  NotebookPen,
  ScanFace,
  Speaker,
  Play,
  SkipForward,
  Power,
  FolderOpen,
  Shirt,
  Paperclip,
  Store,
} from "lucide-vue-next";
import { read, checkModel, enabled } from "./data";
import { stage, modelPath, endpoint, outfitPath } from "../avatar/api";
import CalendarPanel from "./CalendarPanel.vue";
import PublicationButton from "./PublicationButton.vue";
import { activityText } from "./dailyMotion";
import ActivityTablet from "./Tablet.vue";
import MemoryPanel from "./MemoryPanel.vue";
import StudioPanel from "./StudioPanel.vue";
import type { CustomClip } from "../../../../../src/modules/avatar/motion/custom.mjs";
import LiveStage from "../avatar/LiveStage.vue";
import { useNotebook } from "./notebook";
import { useSpeaker, type SpeakerCommand } from "./speaker";
import {
  type Reflex,
  settle,
  feeling,
  type Affect,
} from "../../../../../src/modules/behavior/affect.mjs";
import ThoughtCloud from "./ThoughtCloud.vue";
import { readTurn, type Progress } from "./progress";
import { roomEnvironment, deviceZone } from "./environment";
import WorldEnvironment from "./WorldEnvironment.vue";
import { weatherLabels } from "./weatherLabels";
import InteractionStage from "./InteractionStage.vue";
import Scenery from "./Scenery.vue";
import { usePhoto, type PaintActor } from "./photo";
import RecordingButton from "./RecordingButton.vue";
import type { VideoFrameSink } from "./videoRecording";
import PhotoPrint from "./PhotoPrint.vue";
import { useVoice } from "./voice";
type Message = {
  id: number;
  role: "user" | "assistant" | "system" | "thought";
  content: string;
  created_at: number;
  voice?: boolean;
  music?: boolean;
  trackId?: string;
  trackTitle?: string;
  content_type?: string;
  sources?: { url: string; title: string }[];
};
const id = String(useRoute().params.id),
  path = "/api/profiles/" + encodeURIComponent(id) + "/chat";
const activity = ref<ActivityState | null>(null),
  addonButtons = ref<MenuButton[]>([]),
  expanded = ref(false);
const submittingRevision = ref<string>();
const inputBlocked = computed(
  () =>
    !loaded.value ||
    !enabled.value ||
    !!world.value?.preparing ||
    !!world.value?.asleep,
);
const boardBusy = computed(
  () =>
    inputBlocked.value ||
    (!!activity.value && submittingRevision.value === activity.value.revision),
);
let gameVersion = 0;
async function syncActivity() {
  const n = ++gameVersion;
  try {
    const r = await fetch("/api/profiles/" + id + "/activity", {
      cache: "no-store",
    });
    if (!r.ok) return;
    const data = await r.json();
    if (disposed || n !== gameVersion) return;
    addonButtons.value = data.buttons ?? [];
    activity.value = data.state;
  } catch {}
}
async function command(op: string, index?: number) {
  if (!activity.value || boardBusy.value) return;
  const revision = activity.value.revision;
  submittingRevision.value = revision;
  try {
    await send(false, false, undefined, false, "【互动现场】", {
      op,
      index,
      revision,
    });
    if (!disposed && activity.value?.revision === revision)
      await syncActivity();
  } finally {
    if (submittingRevision.value === revision)
      submittingRevision.value = undefined;
  }
}
const p = ref(await read(id).catch(() => null)),
  avatar = ref(""),
  faceGuide = ref(""),
  log = ref<HTMLElement>(),
  player = ref<InstanceType<typeof LiveStage>>();
const learning = ref<InstanceType<typeof LearningPanel>>();
const foreground = ref<HTMLCanvasElement>();
const memoryPanel = ref<InstanceType<typeof MemoryPanel>>();
const studio = ref<InstanceType<typeof StudioPanel>>(),
  studioOpen = ref(false),
  creating = ref(false);
const original = ref(""),
  outfit = ref("");
const attached = ref<{
    data: string;
    name: string;
    audio: boolean;
    video: boolean;
  }>(),
  picker = ref<HTMLInputElement>(),
  reading = ref(false);
function attach(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0];
  input.value = "";
  if (!file) return;
  const video = file.type === "video/mp4" || /\.mp4$/i.test(file.name);
  if (file.size > (video ? 32 : 8) * 1024 * 1024) {
    notice.value = video
      ? "MP4 请控制在 32 MiB 以内。"
      : "图片或录音请控制在 8 MB 以内。";
    return;
  }
  const reader = new FileReader();
  reading.value = true;
  reader.onerror = () => {
    reading.value = false;
    notice.value = "文件读取失败。";
  };
  reader.onload = () => {
    reading.value = false;
    const data = String(reader.result)
      .replace(/^data:[^;]*;base64,/, (p) =>
        video ? "data:video/mp4;base64," : p,
      )
      .replace(/^data:audio\/(x-wav|wave);/, "data:audio/wav;")
      .replace(/^data:audio\/mp3;/, "data:audio/mpeg;");
    if (
      !/^data:(image\/(png|jpeg|webp)|audio\/(mpeg|wav)|video\/mp4);base64,/.test(
        data,
      )
    ) {
      notice.value = "请选择 PNG、JPEG、WebP、MP3、WAV 或 MP4。";
      return;
    }
    attached.value = {
      data,
      name: file.name,
      audio: data.startsWith("data:audio/"),
      video,
    };
    notice.value = "";
  };
  reader.readAsDataURL(file);
}
function invite(action: string, button?: { key: string; value: string }) {
  if (inputBlocked.value) {
    logStatus(
      world.value?.asleep
        ? "睡着了，请先唤醒。"
        : "暂时无法发出邀请，请稍后再试。",
    );
    return;
  }
  placesOpen.value = false;
  void send(
    false,
    false,
    undefined,
    false,
    "【互动请求】" + action,
    undefined,
    button,
  );
}
function inviteTravel(event: Event) {
  const el = event.target as HTMLSelectElement;
  const current = world.value;
  if (!current) return;
  if (current.actorPlace) return refreshWorld(el.value);
  const label = el.selectedOptions[0].text;
  el.value = current.location;
  invite("一起去「" + label + "」");
}
function invitePosture(event: Event) {
  const el = event.target as HTMLSelectElement;
  const label = el.selectedOptions[0].text;
  el.value = world.value?.stance || "auto";
  invite("调整姿态为「" + label + "」");
}
const progress = ref<Progress>({ phase: "thinking" });
const messages = ref<Message[]>([]),
  text = ref(""),
  pending = ref(false),
  sending = ref(0),
  notice = ref(""),
  subtitle = ref("");
const thoughts = ref(false),
  sound = ref(true),
  loaded = ref(false);
const narrow = window.matchMedia("(max-width: 820px)");
const journalKey = "soulstage:journalCollapsed";
const historyOpen = ref(false);
function restoreJournal() {
  historyOpen.value =
    !narrow.matches && localStorage.getItem(journalKey) !== "1";
}
restoreJournal();
narrow.addEventListener("change", restoreJournal);
onBeforeUnmount(() => narrow.removeEventListener("change", restoreJournal));
function toggleJournal() {
  historyOpen.value = !historyOpen.value;
  if (!narrow.matches)
    localStorage.setItem(journalKey, historyOpen.value ? "0" : "1");
  if (historyOpen.value) {
    if (narrow.matches) closePanels();
    void scroll();
  }
}
const { lips, playing, play, stop, unlock, stream } = useVoice(path);
const affect = ref(settle()),
  reaction = ref<Reflex>(),
  release = ref<number>();
const {
  player: roomSpeaker,
  on: speakerOn,
  paused,
  volume,
  tracks,
  current,
  panel,
  run: controlSpeaker,
  playGenerated,
  add,
  loadLibrary,
  uploading,
  select,
  state: speakerState,
  close: closeSpeaker,
} = useSpeaker(playing, notice, path);
watch([original, outfit, sending, playing], () => {
  if (!sending.value && !playing.value)
    avatar.value = outfit.value || original.value;
});
const {
  world,
  localClock,

  veil,
  open: placesOpen,
  quiet,
  paused: quietWait,
  continuous,
  setContinuous,
  switchingThought,
  error: sceneError,
  layout,
  actor,
  actorStyle,
  refresh: refreshWorld,
  move,
  position,
  foot,
  url: worldUrl,
} = roomEnvironment(
  id,
  enabled,
  (ongoing) =>
    loaded.value &&
    !sending.value &&
    !playing.value &&
    !editing.value &&
    (ongoing ||
      (!text.value.trim() &&
        !attached.value &&
        !reading.value &&
        !studioOpen.value &&
        !panel.value &&
        !placesOpen.value)) &&
    !quietWait.value,
  (ongoing) => send(true, false, undefined, ongoing),
);
const night = computed(() => !!world.value?.lightsOff);
watch([() => world.value?.form, () => world.value?.selected?.id], () => {
  const state = world.value;
  if (state?.form === "2d") outfit.value = outfitPath(id, state.selected);
});
watch(avatar, (_, old) => {
  if (old) void refreshWorld();
});
const {
  open: notesOpen,
  items: notes,
  refresh: refreshNotes,
  error: noteError,
} = useNotebook(
  id,
  () => send(true, true),
  async () => {
    if (!sending.value) await history();
  },
);
const mood = ref("");
watch([thoughts, affect], ([show], _, cleanup) => {
  if (!show) return;
  const update = () => (mood.value = feeling(settle(affect.value)));
  update();
  const id = window.setInterval(update, 5000);
  cleanup(() => window.clearInterval(id));
});
const interaction = ref<InstanceType<typeof InteractionStage>>();
const scenery = ref<InstanceType<typeof Scenery>>();
const stage3 = ref<InstanceType<typeof SpatialStage>>();
const spatialAction = ref({ name: "idle", at: 0 });
watch(
  () => world.value?.shared?.impulse?.id,
  () => {
    const impulse = world.value?.shared?.impulse;
    if (impulse && !sending.value) reaction.value = impulse;
  },
);
watch(
  () => world.value?.shared?.gesture?.at,
  () => {
    const gesture = world.value?.shared?.gesture;
    if (!gesture || gesture.private || !world.value?.objectState) return;
    const elapsed = world.value.objectState.serverNow - gesture.at;
    if (elapsed >= 2500) return;
    if (world.value.form === "2d") player.value?.perform(gesture.id);
    else
      spatialAction.value = {
        name: gesture.id,
        at: performance.now() - Math.max(0, elapsed),
      };
  },
);
const editing = ref(false);
const bearings = [
  ["front", "正面"],
  ["left", "左侧"],
  ["right", "右侧"],
  ["back", "背面"],
];
async function arrange(data: Record<string, unknown>) {
  if (!world.value) return;
  await refreshWorld("arrange", {
    ...data,
    location: world.value.location,
    revision: world.value.place.revision,
  });
  if (
    (data.op === "turn" || data.op === "check" || data.op === "engineer") &&
    world.value?.repairMessage
  )
    logStatus(world.value.repairMessage);
}
const preparingLook = ref(false);
async function makeWhole() {
  if (
    preparingLook.value ||
    !confirm(
      "使用当前穿搭立绘制作整套动作？最多两次生图和一次视觉检视，可能产生费用。",
    )
  )
    return;
  preparingLook.value = true;
  try {
    await refreshWorld("?whole");
    if (world.value?.repairMessage) logStatus(world.value.repairMessage);
  } finally {
    preparingLook.value = false;
  }
}
async function openEditor() {
  if (world.value?.route?.speed) await refreshWorld("stroll", { stop: true });
  editing.value = true;
  placesOpen.value = false;
}
const session = crypto.randomUUID();
const requests = new Set<AbortController>();
let playback = Promise.resolve();
let generation = 0;
function cancelRequests() {
  generation++;
  for (const c of requests) c.abort();
  requests.clear();
  pending.value = false;
}
type Turn = {
  messages: Message[];
  action: string;
  clip?: CustomClip;
  studioChanged?: boolean;
  worldChanged?: boolean;
  notesChanged?: boolean;
  affect: Affect;
  speaker?: SpeakerCommand;
};
type RoomEvent =
  | { type: "world" }
  | { type: "studio" }
  | {
      type: "sense";
      location?: string;
      kind: "sight" | "hearing";
      ticket: string;
    }
  | { type: "step"; turn: Turn; ticket?: string }
  | { type: "input"; row: Message }
  | { type: "reflex"; impulse: Reflex; affect: Affect }
  | { type: "release"; target: number };
const repairingWidth = ref(false);
async function repairWidth(turn = false) {
  if (repairingWidth.value) return;
  repairingWidth.value = true;
  try {
    await refreshWorld(turn ? "repair-turn" : "repair-width");
    logStatus(world.value?.repairMessage || "检修结果请以当前穿搭为准。");
  } finally {
    repairingWidth.value = false;
  }
}
const diagnostics = ref<Message[]>([]);
const diagnosticKey = "soulstage:journal:" + id;
try {
  const previous = JSON.parse(sessionStorage.getItem(diagnosticKey) ?? "[]");
  if (Array.isArray(previous))
    diagnostics.value = previous
      .filter(
        (m) =>
          m?.role === "system" && m.id < 0 && typeof m.content === "string",
      )
      .slice(-80);
} catch {}
let localId = diagnostics.value.at(-1)?.id ?? 0;
function logStatus(content?: string) {
  if (!content || disposed) return;
  const last = diagnostics.value.at(-1);
  if (last?.content === content && Date.now() - last.created_at < 15000) return;
  diagnostics.value = [
    ...diagnostics.value.slice(-79),
    { id: --localId, role: "system", content, created_at: Date.now() },
  ];
  try {
    sessionStorage.setItem(diagnosticKey, JSON.stringify(diagnostics.value));
  } catch {}
  void scroll();
}
const journal = computed(() =>
  [...messages.value, ...diagnostics.value].sort(
    (a, b) => a.created_at - b.created_at,
  ),
);
watch(notice, (value) => {
  if (value) {
    logStatus(value);
    notice.value = "";
  }
});
watch(
  [
    sceneError,

    noteError,
    () => world.value?.stage?.phase,
    () => world.value?.job?.phase,
    () => world.value?.viewJob?.phase,
    () =>
      world.value?.asleep
        ? world.value.sleepPending
          ? "正在准备睡姿…"
          : !world.value.sleepImage
            ? "睡姿画面暂不可用。"
            : ""
        : "",
  ],
  (values, old) =>
    values.forEach((v, i) => {
      if (v && v !== old[i]) logStatus(String(v));
    }),
);
function merge(rows: Message[]) {
  const unique = new Map(messages.value.map((m) => [m.id, m]));
  for (const row of rows) unique.set(row.id, row);
  messages.value = [...unique.values()].sort((a, b) => a.id - b.id);
  void scroll();
}

let disposed = false,
  version = 0,
  timer: number | undefined;
function onReturn() {
  if (!document.hidden && !disposed && !sending.value) {
    void history();
    void syncActivity();
    void studio.value?.refresh();
  }
}
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", onReturn);
  disposed = true;
  cancelRequests();
  version++;
  clearTimeout(timer);
});
async function scroll() {
  await nextTick();
  if (log.value) log.value.scrollTop = log.value.scrollHeight;
}
async function history() {
  const n = ++version;
  try {
    const res = await fetch(
      path + "?room=1" + (thoughts.value ? "&thoughts=1" : ""),
    );
    if (!res.ok) throw Error();
    const rows = await res.json();
    if (n !== version || disposed) return;
    messages.value = rows.messages;
    affect.value = rows.affect;
    loaded.value = true;
    await scroll();
  } catch {
    notice.value = "聊天记录暂时打不开，请刷新页面。";
  }
}
watch(
  () => world.value?.asleep,
  () => void syncActivity(),
);
onMounted(async () => {
  if (!p.value?.done) return;
  document.addEventListener("visibilitychange", onReturn);
  void loadLibrary();
  void stage(id)
    .then((s) => {
      if (s.model) original.value = modelPath(id, s.model);
      if (s.model?.face)
        faceGuide.value =
          endpoint(id) + "/models/" + s.model.version + "/face.png";
    })
    .catch(() => {
      notice.value = "形象暂时无法加载。";
    });
  await Promise.all([history(), checkModel(), syncActivity()]);
});
function showLine(line: string) {
  clearTimeout(timer);
  subtitle.value = line;
  timer = window.setTimeout(
    () => {
      if (!playing.value) subtitle.value = "";
    },
    Math.min(16000, 4000 + line.length * 110),
  );
}
watch(playing, (now, previous) => {
  if (!now && previous) {
    clearTimeout(timer);
    timer = window.setTimeout(() => (subtitle.value = ""), 1100);
  }
});
const changing = ref(false);
let onLoaded: ((url: string, ok: boolean) => void) | undefined;
function modelLoaded(url: string, ok: boolean) {
  onLoaded?.(url, ok);
}
const pause = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
let receiving = false;
async function receiveOutfit(key: string) {
  if (
    disposed ||
    receiving ||
    !loaded.value ||
    !enabled.value ||
    world.value?.asleep
  )
    return;
  receiving = true;
  try {
    await send(true, false, key);
  } finally {
    receiving = false;
    if (!disposed) void studio.value?.refresh();
  }
}
async function changeClothes(key: string) {
  if (!key || disposed) return false;
  const base = "/api/profiles/" + id + "/studio";
  const old = avatar.value;
  await player.value?.settled();
  try {
    const data = await (await fetch(base)).json();
    const item = data.items.find((r: { id: string }) => r.id === key);
    if (key !== "original" && item?.status !== "ready") return false;
    const url = key === "original" ? original.value : outfitPath(id, item);
    if (!url) return false;
    changing.value = true;
    await pause(480);
    if (disposed) return false;
    if (url !== old) {
      const ready = new Promise<boolean>((resolve) => {
        const timer = window.setTimeout(() => resolve(false), 24000);
        onLoaded = (loadedUrl, ok) => {
          if (loadedUrl === url) {
            clearTimeout(timer);
            resolve(ok);
          }
        };
      });
      avatar.value = url;
      if (!(await ready) || disposed) throw Error("outfit not ready");
    }
    const result = await fetch(base + "/" + key + "/equip", { method: "POST" });
    if (!result.ok) throw Error("newer choice");
    outfit.value = key === "original" ? "" : url;
    await Promise.all([refreshWorld(), studio.value?.refresh()]);
    return true;
  } catch {
    avatar.value = old;
    notice.value = "这套衣服暂时没换上，先保留原来的穿着。";
    return false;
  } finally {
    onLoaded = undefined;
    changing.value = false;
    if (!disposed) await pause(510);
  }
}
async function perform(
  line: Message | undefined,
  action: string,
  clip?: CustomClip,
): Promise<boolean> {
  if (spatial.value && !hybrid.value) {
    if (action === "spatial_dress") {
      await refreshWorld();
      await nextTick();
      if (!(await stage3.value?.ready())) return false;
    }
    spatialAction.value = { name: action, at: performance.now() };
  }
  if (action.startsWith("dress:")) {
    if (line) await perform(line, "idle");
    return changeClothes(action.slice(6));
  }
  if (action.startsWith("stage:")) {
    await player.value?.settled();
    await refreshWorld();
    if (action === "stage:leave" || action === "stage:return") {
      await pause(680);
      await refreshWorld();
      const scene = world.value;
      return (
        !!scene?.stage &&
        (action === "stage:leave"
          ? !!scene.stage.away
          : !scene.actorPlace && !scene.stage.away)
      );
    }
    try {
      return (await interaction.value?.present(action)) ?? false;
    } catch {
      return false;
    }
  }
  let motion = Promise.resolve();
  const start = () => {
    if (disposed) return;
    motion = player.value?.present(action, clip) ?? Promise.resolve();
    if (line) showLine(line.content);
  };
  if (line?.voice && sound.value) {
    try {
      await play(line.id, start);
      await motion;
      return true;
    } catch {
      notice.value = "未能播放配音，可在记录中点喇叭重试。";
    }
  }
  start();
  const reading = line
    ? Math.min(6500, Math.max(850, Array.from(line.content).length * 165))
    : 0;
  await Promise.all([
    motion,
    new Promise((resolve) => setTimeout(resolve, reading)),
  ]);
  return !line?.voice;
}
async function presentTurn(
  turn: Turn,
  ticket: string | undefined,
  signal: AbortSignal,
) {
  if (disposed || signal.aborted) return;
  const music = turn.messages.find(
    (m) => m.role === "system" && m.music && m.voice,
  );
  let ok = false;
  try {
    if (turn.speaker) await controlSpeaker(turn.speaker);
    if (music) await playGenerated(music.id, path);
    if (signal.aborted) return;
    ok = await perform(
      turn.messages.find((m) => m.role === "assistant"),
      turn.action,
      turn.clip,
    );
  } catch {
    if (signal.aborted) return;
    notice.value = "这次播放没有完成，可以继续聊天。";
  }
  if (ticket && !signal.aborted) {
    const response = await fetch(path + "/presented", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        session,
        ticket,
        status: ok ? "played" : "unavailable",
        speaker: speakerState(),
        position: { ...position(), view: scenery.value?.fieldOfView() },
        voice: sound.value,
      }),
    });
    if (!response.ok && response.status !== 409)
      throw Error("presentation stopped");
  }
}
async function send(
  wake = false,
  reminder = false,
  wardrobeEvent?: string,
  ongoing = false,
  invitation?: string,
  operation?: { op: string; index?: number; revision: string },
  addonButton?: { key: string; value: string },
) {
  if (world.value?.asleep || world.value?.preparing) return;
  if (reading.value && !invitation && !reminder && !ongoing) return;
  const file = wake || invitation ? undefined : attached.value;
  const message =
    invitation ||
    (wake
      ? ""
      : text.value.trim() ||
        (file
          ? file.video
            ? "看看这段视频。"
            : file.audio
              ? "听听这段录音。"
              : "看看这张图。"
          : ""));
  if ((!wake && !message) || !loaded.value || !enabled.value) return;
  const controller = new AbortController(),
    { signal } = controller;
  const versionAtSend = generation;
  requests.add(controller);
  sending.value++;
  if (!wake && sound.value) unlock();
  version++;
  notice.value = "";
  if (!wake) {
    quietWait.value = false;
    if (!invitation) {
      text.value = "";
      attached.value = undefined;
    }
  }
  let accepted = false;
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/x-ndjson",
      },
      signal,
      body: JSON.stringify({
        session,
        wake,
        continuous: ongoing,
        reminder,
        wardrobeEvent,
        activity: operation,
        addonButton,
        attachment: file?.data,
        attachmentName: file?.name,
        message,
        night: night.value,
        room: true,
        speaker: speakerState(),
        position: { ...position(), view: scenery.value?.fieldOfView() },
        voice: sound.value,
        thoughts: thoughts.value,
        timeZone: deviceZone(),
      }),
    });
    if (res.status === 409) {
      if (operation || addonButton)
        logStatus((await res.json()).message || "局面已变化。");
      if (!wake && invitation && !operation && !addonButton)
        text.value = [message, text.value].filter(Boolean).join(" ");
      if (!wake && !invitation) {
        text.value = message;
        attached.value = file;
      }
      await refreshWorld();
      return;
    }
    await readTurn<unknown, RoomEvent>(
      res,
      (update) => {
        if (signal.aborted) return;
        progress.value = update;
        pending.value = true;
      },
      (event) => {
        if (signal.aborted) return;
        if (event.type === "sense") {
          let sample: string | null = null;
          try {
            if (!event.location || event.location === world.value?.location)
              sample = spatial.value
                ? (stage3.value?.sample(event.kind) ?? null)
                : (scenery.value?.sample(event.kind) ?? null);
          } catch {}
          void fetch(path + "/presented", {
            method: "POST",
            signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ session, ticket: event.ticket, sample }),
          }).catch(() => {});
          return;
        }
        if (event.type === "studio") {
          void studio.value?.refresh();
          return;
        }
        if (event.type === "world") {
          void refreshWorld();
          return;
        }
        if (event.type === "input") {
          if (operation) void syncActivity();
          accepted = true;
          merge([event.row]);
          if (event.row.role === "system") void refreshNotes();
          return;
        }
        if (event.type === "reflex") {
          reaction.value = event.impulse;
          affect.value = event.affect;
          return;
        }
        if (event.type === "release") {
          release.value = event.target;
          return;
        }
        if (event.type === "step") {
          pending.value = false;
          affect.value = event.turn.affect;
          merge(event.turn.messages);
          if (event.turn.notesChanged) void refreshNotes();
          if (event.turn.worldChanged) {
            void refreshWorld();
            void syncActivity();
          }
          if (event.turn.studioChanged) void studio.value?.refresh();
          playback = playback
            .then(() => presentTurn(event.turn, event.ticket, signal))
            .catch(() => {
              if (!signal.aborted) {
                notice.value = "播放回执未送达，仍可继续发消息。";
              }
            });
        }
      },
    );
  } catch {
    if (!signal.aborted && ongoing)
      notice.value = "连接中断，请确认持续思考状态。";
    if (!signal.aborted && !wake) {
      notice.value = accepted
        ? "消息已送达，回应暂时中断。"
        : "消息未送达，请重试。";
      if (!accepted && !attached.value) attached.value = file;
      if (!accepted && (!invitation || (!operation && !addonButton)))
        text.value = [message, text.value].filter(Boolean).join("\n");
    }
  } finally {
    requests.delete(controller);
    sending.value--;
    if (!requests.size && versionAtSend === generation) pending.value = false;
    if (!disposed && !sending.value) {
      void refreshWorld();
      void syncActivity();
    }
    if (!disposed) await scroll();
  }
}
function speakInput(line: string) {
  if (
    !enabled.value ||
    !loaded.value ||
    world.value?.asleep ||
    world.value?.preparing
  )
    return false;
  void send(false, false, undefined, false, line);
  return true;
}
function replay(m: Message) {
  if (playing.value === m.id) {
    stop();
    return;
  }
  if (sending.value) return;
  sound.value = true;
  unlock();
  playback = playback.then(() => perform(m, "idle")).then(() => {});
}
function toggleContinuous() {
  void setContinuous(!continuous.value);
}
function rest() {
  if (world.value?.route?.speed) void refreshWorld("stroll", { stop: true });
  if (continuous.value) void setContinuous(false);
  quietWait.value = true;
  cancelRequests();
  stop();
  closeSpeaker();
  reaction.value = undefined;
  clearTimeout(timer);
  subtitle.value = "";
  player.value?.perform("idle");
  playback = Promise.resolve();
}
function toggleVoice() {
  sound.value = !sound.value;
  if (!sound.value) stop();
  else unlock();
}
const selector = ref<InstanceType<typeof WorldSwitch>>();
const market = ref<InstanceType<typeof MarketDialog>>();
function wardrobeMarket() {
  market.value?.open(["outfit", "accessory", "collection", "skin"]);
}
async function imported() {
  await Promise.all([
    refreshWorld(),
    syncActivity(),
    selector.value?.refresh(),
    studio.value?.refresh(),
  ]);
}
const hasSkin = ref(false);
const showLearning = ref(false),
  showSpeech = ref(false);
async function supportedTools() {
  const setup = await fetch("/api/setup", { cache: "no-store" })
    .then((r) => r.json())
    .catch(() => null);
  showLearning.value = !!setup?.models?.evolution?.available;
  showSpeech.value = !!setup?.models?.speech?.available;
}
onMounted(supportedTools);
function togglePlaces() {
  if (spatial.value) {
    closePanels();
    selector.value?.show("scene");
    return;
  }
  notesOpen.value = false;
  placesOpen.value = !placesOpen.value;
  studioOpen.value = false;
  panel.value = false;
}
function closePanels() {
  selector.value?.close();
  notesOpen.value = placesOpen.value = studioOpen.value = panel.value = false;
}
function openToolbar() {
  void supportedTools();
  closePanels();
  void syncActivity();
}
function addonInvite(item: MenuButton, value: string) {
  invite(item.request, { key: item.key, value });
}
const liveTexture = ref<HTMLCanvasElement>();
const spatialHeading = {
  direction: "front" as "front" | "back" | "left" | "right",
  walking: false,
  elapsed: 0,
};
const bedFallback = computed(
  () =>
    !!world.value?.asleep &&
    world.value.dimension === "2d" &&
    !world.value.sleepImage,
);
const spatial = computed(
  () => world.value?.dimension === "3d" || bedFallback.value,
);
const hybrid = computed(() => spatial.value && world.value?.form === "2d");
const showThoughtCloud = computed(
  () =>
    pending.value &&
    !world.value?.asleep &&
    !world.value?.preparing &&
    !world.value?.stage?.away &&
    !world.value?.actorPlace,
);
async function changedWorld() {
  placesOpen.value = false;
  studioOpen.value = false;
  editing.value = false;
  faceGuide.value = "";
  await Promise.all([refreshWorld(), syncActivity(), history()]);
  if (!spatial.value || hybrid.value) {
    const state = await stage(id);
    if (state.model) original.value = modelPath(id, state.model);
    if (state.model?.face)
      faceGuide.value =
        endpoint(id) + "/models/" + state.model.version + "/face.png";
    avatar.value = outfit.value || original.value;
  }
}
const recorder = ref<InstanceType<typeof RecordingButton>>();
const recordFrame = shallowRef<VideoFrameSink>();
const paintActor: PaintActor = (ctx, area) =>
  interaction.value?.paint(ctx, area, () => player.value?.photo());
const { takePhoto, photo } = usePhoto(
  () =>
    spatial.value ? stage3.value?.photo() : scenery.value?.photo(paintActor),
  () => ({
    title: [p.value?.identity.name, world.value?.place.name]
      .filter(Boolean)
      .join(" · "),
    clock: world.value?.clock,
  }),
  logStatus,
);
const toolbar = computed<BarAction[]>(() =>
  (
    [
      ...(hasSkin.value && spatial.value
        ? [
            {
              category: "character" as const,
              label: "切换皮肤",
              icon: Shirt,
              run: () => selector.value?.show("skin"),
            },
          ]
        : []),
      {
        category: "character",
        label: "学习与能力",
        supported: showLearning.value,
        icon: GraduationCap,
        run: () => learning.value?.open(),
      },
      {
        category: "character",
        label: "日历与记事本",
        icon: NotebookPen,
        badge: notes.value.length ? String(notes.value.length) : undefined,
        run: () => (notesOpen.value = true),
      },
      {
        category: "character",
        label: world.value?.asleep ? "唤醒" : "睡觉",
        icon: world.value?.asleep ? Sun : BedDouble,
        disabled: !world.value || !!sending.value || !!playing.value,
        run: () => memoryPanel.value?.toggle(),
      },
      {
        category: "character",
        label: "持续思考",
        icon: BrainCircuit,
        active: continuous.value,
        badge: continuous.value ? "运行中" : undefined,
        disabled:
          switchingThought.value ||
          !world.value ||
          world.value.asleep ||
          (!enabled.value && !continuous.value),
        note: world.value?.asleep
          ? "唤醒后可开启"
          : "关页后仍消耗模型额度，入睡自动关闭",
        run: toggleContinuous,
      },
      ...(faceGuide.value
        ? [
            {
              category: "character" as const,
              label: "查看五官辅助线",
              supported: !spatial.value,
              icon: ScanFace,
              href: faceGuide.value,
            },
          ]
        : []),
      {
        category: "interaction",
        label: "衣橱与演出",
        supported:
          !spatial.value || hybrid.value || !!world.value?.wardrobe?.length,
        icon: Shirt,
        badge: creating.value ? "制作中" : undefined,
        run: () => (studioOpen.value = true),
      },
      {
        category: "interaction",
        label: "从市场导入",
        icon: Store,
        run: () =>
          market.value?.open([
            "skill",
            "asset",
            "outfit",
            "accessory",
            "collection",
            "skin",
          ]),
      },
      {
        category: "interaction",
        label: "安静待机",
        icon: CloudMoon,
        note: "停止当前配音和动作",
        run: rest,
      },
      {
        category: "scene",
        label: spatial.value ? "场景与站位" : "场景和环境",
        icon: MapPin,
        disabled: world.value?.asleep,
        run: () => {
          if (spatial.value) selector.value?.show("scene");
          else placesOpen.value = true;
        },
      },
      {
        category: "scene",
        label: "拍照",
        icon: Camera,
        disabled:
          !world.value ||
          !!world.value.preparing ||
          changing.value ||
          !!photo.value,
        note: "制作 1080p 拍立得照片，可题字",
        run: takePhoto,
      },
      {
        category: "scene",
        label: recorder.value?.active ? "停止录制并保存" : "开始录制",
        icon: recorder.value?.active ? Square : Video,
        disabled:
          recorder.value?.busy ||
          (!recorder.value?.active &&
            (!world.value || world.value.preparing || changing.value)),
        note: "录制当前场景、角色配音和字幕",
        run: () => recorder.value?.toggle(),
      },
      {
        category: "scene",
        label: night.value ? "开灯" : "熄灯",
        icon: night.value ? Sun : Moon,
        supported: !!world.value?.lightKey,
        run: () =>
          refreshWorld(
            "?lights=" +
              (night.value ? "on" : "off") +
              "&room=" +
              encodeURIComponent(world.value!.lightKey!),
          ),
      },
      {
        category: "audio",
        label: "音箱与音乐库",
        icon: Speaker,
        badge: speakerOn.value ? "已开启" : undefined,
        run: () => (panel.value = true),
      },
      {
        category: "audio",
        label: sound.value ? "关闭配音" : "开启配音",
        supported: showSpeech.value,
        icon: sound.value ? Volume2 : VolumeX,
        active: sound.value,
        run: toggleVoice,
      },
    ] as BarAction[]
  ).filter((v) => v.supported !== false),
);
</script>
<template>
  <main
    v-if="p?.done"
    class="room"
    :class="{ dim: night, collapsed: !historyOpen }"
  >
    <PhotoPrint v-if="photo" :photo="photo" @close="photo = undefined" />
    <RecordingButton
      ref="recorder"
      v-model:frame="recordFrame"
      menu
      label="对话"
      :audio="() => stream(roomSpeaker)"
      :subtitle="subtitle"
    />
    <section
      class="conversation-scene"
      :class="{ gaming: activity && !world?.asleep, focused: expanded }"
      :inert="world?.preparing"
      :aria-busy="world?.preparing"
    >
      <SpatialStage
        v-if="world && spatial"
        ref="stage3"
        :record-frame="recordFrame"
        :playing-board="!!activity && !expanded"
        :action="spatialAction"
        :key="
          [
            id,
            world.location,
            bedFallback,
            world.form,
            world.skinId,
            world.sceneVersion,
          ].join(':')
        "
        @status="logStatus"
        :texture="liveTexture"
        :heading="spatialHeading"
        :owner="id"
        :world="world"
        :lip="lips"
        :dark="night"
        :quiet="quiet || quietWait || !sound || !!world.preparing"
      >
        <template v-if="showThoughtCloud" #thought>
          <ThoughtCloud :progress="progress" :show-mood="thoughts" />
        </template>
      </SpatialStage>
      <Scenery
        ref="scenery"
        v-else-if="world"
        :record-frame="
          world.asleep || world.actorPlace || player?.ready
            ? recordFrame
            : undefined
        "
        :paint-actor="paintActor"
        :world="world"
        :foreground="foreground"
        :foot="foot"
        :url="worldUrl"
        :quiet="quiet || quietWait || !sound || !!world.preparing"
        @layout="
          (room, style) => {
            layout = room;
            actorStyle = style;
          }
        "
      />
      <div v-else class="backdrop"></div>
      <MarketDialog ref="market" :owner="id" @changed="imported" />
      <div class="bar">
        <button
          class="who"
          :disabled="world?.asleep"
          title="场景和环境"
          aria-label="场景和环境"
          :aria-expanded="placesOpen"
          @click="togglePlaces"
        >
          {{ p.identity.name }}<MapPin /><span class="place-name"
            >{{ world?.place.name
            }}<template v-if="localClock">
              · {{ localClock.time }}</template
            ></span
          >
        </button>
        <WorldSwitch
          :environment="world"
          @environment-changed="refreshWorld()"
          ref="selector"
          :fixtures="world?.fixtures"
          :resident-name="p.identity.name"
          :at-home="world?.shared?.atHome"
          :invite-disabled="inputBlocked || !!(activity && !activity.winner)"
          @invite="invite"
          :form="world?.form"
          @support="hasSkin = $event"
          @market="
            (kind) =>
              market?.open(kind === 'skin' ? ['skin'] : ['scene', 'world'])
          "
          @failure="logStatus"
          :owner="id"
          :spatial="spatial"
          :disabled="
            !!world?.asleep ||
            !!world?.preparing ||
            !!sending ||
            !!playing ||
            !!(activity && !activity.winner)
          "
          @changed="changedWorld"
        />
        <ActionBar
          :items="toolbar"
          :addons="addonButtons"
          :busy="inputBlocked"
          :asleep="!!world?.asleep"
          :playing-game="!!activity && !activity.winner"
          @open="openToolbar"
          @history="toggleJournal"
          @invite="addonInvite"
        />
      </div>
      <section
        v-if="notesOpen"
        class="speaker-panel notes"
        aria-label="重要事项"
      >
        <div>
          <strong>记事本 · {{ notes.length }}</strong
          ><button aria-label="收起记事本" @click="notesOpen = false">
            <X />
          </button>
        </div>
        <CalendarPanel :id="id" :zone="world?.clock.zone" :busy="!!sending" />

        <small v-if="!noteError && !notes.length"
          >还没有待办。可以说“10 秒后提醒我关火”。</small
        >
        <div v-for="note in notes" :key="note.id" class="note-item">
          <span
            ><small>{{
              new Date(note.due).toLocaleString("zh-CN", {
                timeZone: world?.clock.zone,
                month: "long",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })
            }}</small
            >{{ note.task }}</span
          >
          <button @click="refreshNotes(note.id)">取消</button>
        </div>
      </section>
      <section
        v-if="placesOpen && world && !world.asleep"
        class="places speaker-panel"
      >
        <div>
          <strong
            >{{ world.place.name }} ·
            {{
              world.local && world.weatherData
                ? world.weatherData.label
                : weatherLabels[world.nature?.sky ?? world.weather]
            }}</strong
          ><button aria-label="收起场景" @click="placesOpen = false">
            <X />
          </button>
        </div>
        <button @click="market?.open(['world', 'scene'])">
          <Store :size="16" />从市场导入世界或场景
        </button>
        <button
          v-if="world.job?.error && world.job.retryable"
          @click="refreshWorld('?retry-scene')"
        >
          重新准备「{{ world.job.name }}」
        </button>
        <WorldEnvironment :world="world" @changed="refreshWorld()" />
        <small>{{ world.place.description }}</small>
        <small v-if="world.place.fixed?.length"
          >背景 · {{ world.place.fixed.join("、") }}</small
        >
        <template v-if="world.extensions">
          <template v-for="(values, id) in world.extensions.metrics" :key="id">
            <small v-if="Object.keys(values).length === 1"
              >{{ world.extensions.labels[id] }} ·
              {{ Number(Object.values(values)[0].toFixed(2)) }}</small
            >
          </template>
        </template>
        <small v-for="s in world.extensions?.senses" :key="s.id + s.text">{{
          s.text
        }}</small>
        <small v-for="item in world.stage?.items" :key="item.id"
          ><template v-if="world.extensions?.conditions[item.id] != null"
            >{{ item.name }} · 剩余
            {{ world.extensions.conditions[item.id].toFixed(1) }}%</template
          ></small
        >
        <small v-if="world.place.objects?.length"
          >独立物件 ·
          {{ world.place.objects.map((o) => o.name).join("、") }}</small
        >
        <small v-if="world.place.omitted?.length"
          >未通过检视 · {{ world.place.omitted.join("、") }}</small
        >
        <template
          v-if="!world.place.indoor && (world.place.seasons?.length ?? 0) < 4"
        >
          <button
            :disabled="!!world.job && !world.job.error"
            @click="refreshWorld('seasons')"
          >
            补齐四季画面
          </button>
          <small
            >每个缺少的季节会调用一次生图和一次视觉检查，最多四组。通过后按当地季节切换。</small
          >
        </template>
        <template
          v-if="!world.asleep && !world.place.original && !world.actorPlace"
        >
          <button
            :disabled="!!world.preparing || !!sending || !!playing"
            @click="refreshWorld('inspect-space')"
          >
            检修场景空间
          </button>
          <small
            >天理会标定地面、家具比例和行走路线，试走通过后更新。最多调用 4
            次天理和 5 次视觉，可能产生费用。</small
          >
        </template>
        <template v-if="world.layered && !world.asleep">
          <button
            :disabled="repairingWidth || !!sending || !!playing"
            @click="repairWidth()"
          >
            {{ repairingWidth ? "检修中…" : "检修三视图宽度" }}
          </button>
          <button
            v-if="world.whole && world.rear"
            :disabled="repairingWidth || !!sending || !!playing"
            @click="repairWidth(true)"
          >
            检修转身
          </button>
          <small>转身检修会按当前穿搭重绘并检视连续姿态，可能产生费用。</small>
          <small
            >按参考图校准当前穿搭。复用已有素材，天理和角色各检视一次，可能产生费用。</small
          >
        </template>
        <button
          v-if="world.fit && Object.keys(world.fit).length"
          :disabled="!!sending || !!playing"
          @click="refreshWorld('reset-fit')"
        >
          撤销当前穿搭的动作校正
        </button>
        <select
          v-if="world.whole"
          aria-label="手臂姿态"
          :value="world.stance || 'auto'"
          @change="invitePosture"
        >
          <option value="auto">姿态 · 自然站立</option>
          <option value="together">双手交叠</option>
          <option value="listen">曲臂倾听</option>
          <option value="waist">单手扶腰</option>
          <option value="folded">交叉抱臂</option>
          <option value="think">抬手思考</option>
          <option value="excited">双手捧在胸前</option>
          <option value="offer">摊手</option>
          <option value="explain">解释</option>
          <option value="greet">挥手</option>
          <option value="relaxed">放松</option>
        </select>
        <button
          v-else-if="world.layered"
          :disabled="preparingLook || !!sending"
          title="生成整套身体和两组转身图并检视，可能产生模型费用"
          @click="makeWhole"
        >
          {{ preparingLook ? "试穿中…" : "生成整套动作" }}
        </button>
        <small v-if="world.actorPlace"
          >镜头跟着你。选择{{ world.actorPlace }}可以回到{{
            p.identity.name
          }}身边。</small
        >
        <select
          aria-label="切换地点"
          :value="world.location"
          @change="inviteTravel"
        >
          <option v-for="loc in world.locations" :key="loc.id" :value="loc.id">
            {{ loc.id === "home" ? "客厅" : loc.name }}
          </option>
          <optgroup
            v-if="world.outings?.length"
            label="出门 · 自动进入 3D 场景"
          >
            <option v-for="loc in world.outings" :key="loc.id" :value="loc.id">
              {{ loc.name }}
            </option>
          </optgroup>
        </select>
        <div v-if="layout?.window && !world.actorPlace">
          <button
            :disabled="inputBlocked"
            @click="
              invite(world.weather === 'rain' ? '去窗边看雨' : '走到窗边')
            "
          >
            {{ world.weather === "rain" ? "去窗边看雨" : "走到窗边" }}
          </button>
          <button :disabled="inputBlocked" @click="invite('走回房间中间')">
            走回来
          </button>
        </div>
        <div v-if="world.stage && !world.actorPlace">
          <button
            v-if="world.stage.away"
            :disabled="inputBlocked"
            @click="invite('回到镜头前')"
          >
            回到镜头前
          </button>
          <button
            v-if="world.stage.held"
            :disabled="inputBlocked"
            @click="invite('再给我看一眼' + world.stage.held.name)"
          >
            再看一眼
          </button>
          <button
            v-if="world.stage.held"
            :disabled="inputBlocked"
            @click="invite('放下' + world.stage.held.name)"
          >
            放下{{ world.stage.held.name }}
          </button>
        </div>
        <template v-if="!world.actorPlace">
          <div v-if="world.sheets?.length" class="directions">
            <button
              v-for="[key, label] in bearings"
              :key="key"
              :aria-pressed="world.facing === key"
              :disabled="
                !!world.stage?.away || !!world.stage?.held || inputBlocked
              "
              @click="invite('转向' + label)"
            >
              {{ label }}
            </button>
          </div>
          <template v-if="!world.layered">
            <button
              :disabled="!!world.viewJob?.working"
              @click="refreshWorld('views')"
            >
              {{
                world.viewJob?.working
                  ? "准备中"
                  : world.profile
                    ? "升级三视角分层"
                    : "准备三视图与转身动作"
              }}
            </button>
            <small>{{
              world.viewJob?.working
                ? "在后台绘制，可以继续聊天。"
                : "首次生成三视图、身体、打底衣、外衣和头发，最多六次生图、三次检视。之后按需替换衣物。"
            }}</small>
          </template>
          <div
            v-if="world.place.road && world.sheets?.length"
            class="directions"
          >
            <button @click="invite('向左散步')">向左散步</button>
            <button @click="refreshWorld('stroll', { stop: true })">
              停下
            </button>
            <button @click="invite('向右散步')">向右散步</button>
          </div>
        </template>
        <div class="directions">
          <button
            v-if="world.place.library?.length && !world.place.original"
            @click="openEditor"
          >
            布置场景
          </button>
          <button
            v-if="world.place.canRestore"
            @click="arrange({ op: 'original' })"
          >
            {{ world.place.original ? "使用分层场景" : "切回原景" }}
          </button>
        </div>
        <button
          v-for="lamp in world.place.objects?.filter(
            (o) => o.motion === 'glow',
          )"
          :key="lamp.uid"
          @click="arrange({ op: 'toggle', uid: lamp.uid })"
        >
          {{ lamp.on ? "关闭" : "打开" }}{{ lamp.style?.name ?? lamp.name }}
        </button>
        <label><input type="checkbox" v-model="quiet" />关闭环境音</label>
        <label><input type="checkbox" v-model="quietWait" />暂停自主活动</label>
        <small v-if="continuous"
          >持续思考已开启。关闭页面后仍会调用模型，入睡时自动关闭。</small
        >
        <RouterLink to="/settings/general">发言上限与主动思考间隔 ↗</RouterLink>
      </section>
      <section
        class="speaker-panel spatial-closet"
        v-if="studioOpen && spatial && !hybrid"
      >
        <div class="row">
          <strong>3D 衣橱</strong
          ><button aria-label="收起衣橱" @click="studioOpen = false">
            <X />
          </button>
        </div>
        <p>正在穿 · {{ world?.wearing }}</p>
        <button @click="wardrobeMarket">从市场导入服装或配饰</button>
        <small>挑一套邀请她换上，也可以在对话里告诉她想怎么搭配。</small>
        <button
          v-for="look in world?.wardrobe"
          :key="look.name"
          class="look"
          :disabled="inputBlocked || look.name === world?.wearing"
          @click="
            studioOpen = false;
            invite('换上「' + look.name + '」');
          "
        >
          <strong>{{ look.name }}</strong><small>{{
            Object.values(look.pieces).filter(Boolean).join(" · ")
          }}</small>
        </button>
        <p v-if="!world?.wardrobe?.length">
          当前角色包未提供可替换的三维单品。
        </p>
        <strong>动作与表情</strong>
        <div class="positions">
          <button
            v-for="a in ['挥手', '点头', '微笑', '害羞', '跳跃', '跳舞']"
            :key="a"
            @click="
              studioOpen = false;
              invite(a);
            "
          >
            {{ a }}
          </button>
        </div>
      </section>
      <StudioPanel
        v-if="!spatial || hybrid"
        @market="wardrobeMarket"
        @status="logStatus"
        ref="studio"
        :id="id"
        :open="studioOpen"
        :busy="inputBlocked"
        @close="studioOpen = false"
        @working="creating = $event"
        @arrival="receiveOutfit"
        @wear="outfit = $event"
        @suggest="invite"
      />
      <section v-if="panel" class="speaker-panel" aria-label="房间音箱">
        <div>
          <strong>{{
            speakerOn ? (paused ? "已暂停" : "正在播放") : "音箱"
          }}</strong><button aria-label="收起音箱" @click="panel = false">
            <X />
          </button>
        </div>
        <select aria-label="曲目" :value="current" @change="select">
          <option v-for="(track, i) in tracks" :value="i" :key="track.url">
            {{ track.title }}
          </option>
        </select>
        <div>
          <button
            :aria-label="speakerOn && !paused ? '暂停' : '播放'"
            @click="
              notice = '';
              controlSpeaker({
                operation: speakerOn && !paused ? 'pause' : 'resume',
              });
            "
          >
            <component :is="speakerOn && !paused ? Pause : Play" />
          </button>
          <button
            aria-label="下一首"
            @click="controlSpeaker({ operation: 'next' })"
          >
            <SkipForward />
          </button>
          <input
            aria-label="音箱音量"
            type="range"
            min="0"
            max="1"
            step="0.01"
            v-model.number="volume"
          />
          <button
            aria-label="关闭音箱"
            @click="controlSpeaker({ operation: 'stop' })"
          >
            <Power />
          </button>
        </div>
        <label
          ><FolderOpen />{{ uploading ? "正在保存音乐…" : "上传本地音乐"
          }}<input
            :disabled="uploading"
            type="file"
            accept=".mp3,.wav,.ogg,.flac,.m4a"
            multiple
            @change="add"
        /></label>
        <RouterLink to="/music">打开音乐库 ↗</RouterLink
        ><small>保存在本机素材库，所有角色可点播。单首最多 48 MB。</small>
      </section>
      <SceneEditor
        v-if="editing && world && !world.asleep && !world.place.original"
        :key="world.location"
        :world="world"
        :url="worldUrl"
        :save="arrange"
        @close="editing = false"
      />
      <LearningPanel ref="learning" :owner="id" @changed="refreshWorld()" />
      <div ref="veil" class="scene-wipe" aria-hidden="true"></div>
      <div
        class="actor"
        v-if="!spatial || hybrid"
        v-show="!spatial && !world?.asleep"
        :class="{ offstage: !world || world.actorPlace, changing }"
        ref="actor"
        :style="actorStyle"
      >
        <ThoughtCloud
          v-if="!spatial && showThoughtCloud"
          :progress="progress"
          :show-mood="thoughts"
        />
        <InteractionStage
          ref="interaction"
          :stage="world?.stage"
          :world="world"
          :url="worldUrl"
          @error="notice = $event"
        >
          <LiveStage
            @status="logStatus"
            @surface="liveTexture = $event"
            :spatial-heading="hybrid ? spatialHeading : undefined"
            :world="world"
            :world-url="worldUrl"
            v-if="avatar"
            :key="
              (hybrid ? '3d' : '2d') +
              avatar +
              (world?.profile?.id ?? '') +
              (world?.rear?.id ?? '') +
              (world?.sheets?.map((s) => s.id).join('') ?? '') +
              (world?.whole ?? '')
            "
            :room="hybrid ? undefined : layout"
            :scene-wind="
              world?.nature
                ? world.nature.wind * (world.place.indoor ? 0.24 : 1)
                : undefined
            "
            :fit="world?.fit"
            :asleep="world?.asleep"
            :waiting="
              !spatial &&
              !activity &&
              !world?.asleep &&
              !world?.actorPlace &&
              (!world?.facing || world.facing === 'front') &&
              !world?.stage?.away &&
              !sending &&
              !playing &&
              !quietWait
            "
            @loaded="modelLoaded"
            @drift="move"
            :url="avatar"
            :lip="lips"
            :affect="affect"
            :reaction="reaction"
            :release="release"
            :speaking="!!playing"
            ref="player"
          />
        </InteractionStage>
      </div>
      <canvas
        ref="foreground"
        v-show="!spatial && !!world?.place.objects?.length && !world.asleep"
        class="scene-foreground"
        aria-hidden="true"
      ></canvas>
      <ActivityBoard
        v-if="activity && !world?.asleep"
        :state="activity"
        :name="p.identity.name"
        :busy="boardBusy"
        :subtitle="subtitle"
        :audio="sound"
        @command="command"
        @invite="invite"
        @expand="expanded = $event"
      />
      <div class="composer">
        <small v-if="world?.asleep" class="line"
          >{{ p.identity.name }}睡着了，请先唤醒。</small
        >
        <small v-else-if="world?.actorPlace" class="line"
          >{{ p.identity.name }}在{{ world.actorPlace }}，你在{{
            world.place.name === "家" ? "客厅" : world.place.name
          }}。</small
        >
        <small v-else-if="world?.stage?.away" class="line">{{
          world.stage.away
        }}</small>
        <p v-if="subtitle && !activity" class="line">{{ subtitle }}</p>
        <button
          v-if="attached"
          class="attachment"
          @click="attached = undefined"
        >
          {{ attached.name }} <X />
        </button>
        <input
          ref="picker"
          hidden
          type="file"
          accept="image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,.wav,video/mp4,.mp4"
          @change="attach"
        />
        <form v-if="!world?.asleep" @submit.prevent="send()">
          <button
            type="button"
            aria-label="分享图片、录音或视频"
            title="图片、录音或 MP4（最多 32 MiB）。也可粘贴 B 站、YouTube、Vimeo 公开链接。仅分析视频画面。"
            @click="picker?.click()"
          >
            <Paperclip />
          </button>
          <input
            aria-label="消息"
            autocomplete="off"
            v-model="text"
            :placeholder="
              sending
                ? '还可以接着说…'
                : world?.shared
                  ? '私聊 · 只有' + p.identity.name + '能听到…'
                  : '说点什么吧…'
            "
            :disabled="!loaded || !enabled"
            maxlength="1200"
          />
          <VoiceInput
            :key="id"
            :disabled="!loaded || !enabled || !!world?.preparing"
            :playback="!!playing"
            :limit="1200"
            :submit="speakInput"
            @unlock="sound && unlock()"
            @draft="text = [text, $event].filter(Boolean).join(' ')"
          />
          <button
            type="submit"
            class="send"
            aria-label="发送"
            :disabled="!enabled || reading || (!text.trim() && !attached)"
          >
            <Send />
          </button>
        </form>
      </div>
    </section>
    <div
      v-if="world?.preparing"
      class="preparing-room"
      role="status"
      aria-live="polite"
    >
      <div><Moon />环境准备中<span>…</span></div>
    </div>
    <button
      type="button"
      class="journal-toggle"
      :aria-label="historyOpen ? '收起聊天记录' : '展开聊天记录'"
      :title="historyOpen ? '收起聊天记录' : '展开聊天记录'"
      aria-controls="chat-journal"
      :aria-expanded="historyOpen"
      @click="toggleJournal"
    >
      <ChevronRight aria-hidden="true" />
    </button>
    <aside id="chat-journal" v-show="historyOpen" class="journal">
      <div class="journal-title">
        <h2><MessageCircle />{{ world?.shared ? "私聊记录" : "聊天记录" }}</h2>
        <label
          ><input
            type="checkbox"
            v-model="thoughts"
            :disabled="!!sending"
            @change="history"
          />展示思考</label
        >
        <button class="mobile" aria-label="收起" @click="historyOpen = false">
          <X />
        </button>
      </div>
      <div v-if="world?.shared?.life?.activity" class="life-task">
        {{ world.shared.life.activity.name }} ·
        {{ activityText(world.shared.life.activity) }}
        <progress
          v-if="world.shared.life.activity.progress != null"
          :value="world.shared.life.activity.progress"
          max="1"
        />
      </div>
      <div v-else-if="world?.shared?.life?.pausedActivity" class="life-task">
        {{ world.shared.life.pausedActivity.name }} · 已暂停
      </div>
      <PublicationButton :actor="id" compact />
      <ActivityTablet :owner="id" :name="p.identity.name" scope="chat" />
      <MemoryPanel
        ref="memoryPanel"
        :id="id"
        :name="p.identity.name"
        :zone="world?.clock.zone"
        :busy="!!sending || !!playing"
        :asleep="world?.asleep"
        @changed="refreshWorld()"
      />
      <small class="mood" v-if="thoughts">此刻 · {{ mood }}</small>
      <small class="mood" v-if="thoughts && world?.bond"
        >好感 {{ world.bond.score }} · {{ world.bond.stage
        }}<span v-if="world.bond.reason"
          >上次 {{ world.bond.delta > 0 ? "+" : "" }}{{ world.bond.delta }} ·
          {{ world.bond.reason }}</span
        ></small
      >
      <div class="records" ref="log" role="log">
        <p class="system" v-if="!journal.length && !pending">
          <CloudMoon /> {{ p.identity.name }}在家。
        </p>
        <template v-for="m in journal" :key="m.id">
          <div v-if="m.role === 'system'" class="system">
            {{ m.content }}
            <button
              v-if="m.trackId"
              @click="
                controlSpeaker({
                  operation: 'play',
                  asset: { id: m.trackId, title: m.trackTitle || m.content },
                })
              "
              aria-label="重新点播"
            >
              <Play />重播
            </button>
            <button
              v-if="m.music && m.voice"
              @click="playGenerated(m.id, path)"
              aria-label="在音箱重播配乐"
            >
              <Play />重播
            </button>
            <a
              v-for="s in m.sources"
              :key="s.url"
              :href="s.url"
              target="_blank"
              rel="noopener noreferrer"
              >{{ s.title }}</a
            >
          </div>
          <article v-else-if="m.role !== 'thought' || thoughts" :class="m.role">
            <small
              >{{
                m.role === "user"
                  ? "我"
                  : m.role === "thought"
                    ? "内心独白"
                    : p.identity.name
              }}
              ·
              {{
                new Date(m.created_at).toLocaleTimeString([], {
                  timeZone: world?.clock.zone,
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })
              }}
              <span v-if="m.content_type === 'song'">演唱</span>
              <button
                v-if="m.voice"
                @click="replay(m)"
                :disabled="!!sending && playing !== m.id"
                :aria-label="playing === m.id ? '停止播放' : '重播配音'"
              >
                <component :is="playing === m.id ? Pause : Volume2" />
              </button>
            </small>
            <p>{{ m.content }}</p>
          </article>
        </template>
        <div
          class="system"
          v-if="
            world?.dimension === '2d' &&
            world?.asleep &&
            !world.sleepPending &&
            !world.sleepImage
          "
        >
          <button @click="refreshWorld('retry-sleep')">
            重新生成睡姿（生图和检视各一次）
          </button>
        </div>
        <div class="system" v-if="loaded && !enabled">
          <RouterLink class="missing" to="/settings/llm/soul/chat"
            >配置对话模型</RouterLink
          >
        </div>
      </div>
    </aside>
  </main>
  <main v-else class="wrap page">
    无法打开对话，<RouterLink class="link" to="/characters"
      >返回通讯录</RouterLink
    >
  </main>
</template>
<style scoped>
.spatial-closet {
  max-height: 70vh;
  overflow: auto;
}
.room .spatial-closet .look {
  display: grid;
  width: 100%;
  text-align: left;
  gap: 5px;
  border-bottom: 1px solid #ffffff20;
  padding: 13px 4px;
}
.spatial-closet .look small {
  line-height: 1.5;
  color: var(--muted);
  font-size: 12px;
}
.spatial-closet .look:disabled {
  color: #ffcd9e;
  opacity: 0.6;
}

.gaming .bar :deep(.forms) {
  position: static;
}
.gaming .bar :deep(.picker) {
  flex-wrap: wrap;
}
.gaming .bar,
.gaming .composer {
  position: relative;
  flex: none;
}
.gaming .bar {
  width: 100%;
  flex-wrap: wrap;
  padding: 10px 14px;
  row-gap: 6px;
}
.gaming .composer {
  bottom: auto;
  margin: 10px auto 14px;
  max-height: 30%;
  overflow: auto;
}
.gaming .scenery {
  filter: blur(5px) brightness(0.62);
}
.gaming .actor {
  position: absolute;
  top: 0;
  transform: translateX(31%) scale(0.84);
  transform-origin: 50% 60%;
}
.gaming .scene-foreground,
.gaming.focused .actor {
  visibility: hidden;
}
@media (max-width: 720px) {
  .gaming .actor {
    opacity: 0.2;
  }
}

.preparing-room {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: grid;
  place-items: center;
  background: #0a0d20a6;
  backdrop-filter: blur(6px);
  color: #fff1df;
  font-size: 17px;
  letter-spacing: 0.08em;
}
.preparing-room div {
  display: flex;
  align-items: center;
  gap: 10px;
  background: #19192cdc;
  padding: 18px 28px;
  border-radius: 18px;
  border: 1px solid var(--line);
}
.preparing-room svg {
  color: var(--accent);
}
.preparing-room span {
  animation: breathe 1.3s ease-in-out infinite alternate;
}
@keyframes breathe {
  to {
    opacity: 0.25;
  }
}

.room .directions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.room .directions button {
  background: #ffffff0a;
  border-radius: 11px;
  padding: 7px 10px;
}
.room .directions button[aria-pressed="true"] {
  color: var(--accent);
  background: #ffd6a522;
}
.notes {
  max-height: 60%;
  overflow: auto;
}
.note-item {
  border-top: 1px solid var(--line);
  padding: 10px 0;
  overflow-wrap: anywhere;
}
.room .note-item button {
  color: var(--accent);
  flex: none;
}
.room .speaker-panel a {
  color: var(--accent);
  padding: 2px 0;
}
.room .places {
  max-height: calc(100% - 92px);
  overflow: auto;
  left: 16px;
  right: auto;
}
.places label input {
  width: auto;
  margin: 0;
  accent-color: var(--accent);
}
.places a,
.place-name {
  color: var(--accent);
  font:
    13px system-ui,
    sans-serif;
}
.place-name {
  max-width: 10em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 680px) {
  .place-name {
    display: none;
  }
  .room .bar .who {
    font-size: 14px;
    padding: 6px 8px;
  }
}
.dim .scenery {
  filter: brightness(0.46) saturate(0.76);
}

.room .attachment {
  background: #201d37ed;
  border: 1px solid var(--line);
  padding: 6px 12px;
  border-radius: 18px;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.composer input[hidden] {
  display: none;
}

.speaker-panel {
  position: absolute;
  top: 76px;
  right: 20px;
  width: min(320px, 90%);
  z-index: 4;
  border: 1px solid var(--line);
  background: #1a1b30f7;
  border-radius: 20px;
  padding: 14px 18px;
  box-shadow: 0 12px 48px #0a081b55;
  display: grid;
  gap: 10px;
}
.speaker-panel div,
.speaker-panel label {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: space-between;
}
.speaker-panel label {
  cursor: pointer;
  color: var(--accent);
  justify-content: flex-start;
}
.speaker-panel input[type="file"] {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.speaker-panel input[type="range"] {
  min-width: 0;
  flex: 1;
  accent-color: var(--accent);
  padding: 0;
}
.speaker-panel select {
  min-width: 0;
  width: 100%;
}
.speaker-panel small,
.mood {
  color: var(--muted);
  font-size: 12px;
}
.mood {
  padding: 4px 20px;
}
.room {
  display: grid;
  --journal-width: clamp(320px, 29vw, 460px);
  grid-template-columns: minmax(0, 1fr) var(--journal-width);
  height: calc(100dvh - 56px);
  min-height: 420px;
  overflow: hidden;
  position: relative;
}
.conversation-scene,
.journal {
  position: relative;
  min-width: 0;
  min-height: 0;
}
.conversation-scene {
  overflow: hidden;
  isolation: isolate;
  z-index: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.backdrop {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: -1;
  background:
    linear-gradient(
      180deg,
      #100f2747,
      transparent 26%,
      transparent 70%,
      #0c0e25ac
    ),
    url(/stage/living.png) center/cover;
  transition: filter 0.75s;
}
.dim .backdrop {
  filter: brightness(0.43) saturate(0.74);
}
.dim .actor {
  opacity: 0.86;
}
.actor::before {
  content: "";
  pointer-events: none;
  position: absolute;
  bottom: var(--shadow-bottom, 1%);
  width: 26%;
  height: 4%;
  background: radial-gradient(ellipse, #0a091d66, transparent 70%);
}
.bar,
.who,
.bar a,
.bar button,
.journal-title,
h2,
.journal-title label,
form,
small,
.create {
  display: flex;
  align-items: center;
  gap: 8px;
}
.bar {
  position: absolute;
  top: 0;
  inset-inline: 0;
  justify-content: space-between;
  z-index: 2;
  padding: 18px 22px;
}
.who,
.create,
.line,
form,
.missing,
[role="alert"] {
  border: 1px solid #ffffff20;
  background: #19192bb8;
  backdrop-filter: blur(18px);
  border-radius: 22px;
  box-shadow: 0 6px 24px #0002;
}
.room button,
.room a {
  color: inherit;
  padding: 9px;
  border: 0;
  background: none;
  font: inherit;
}
.bar .who,
.room .create {
  background: #161529ad;
  border: 1px solid #ffffff20;
  padding: 4px 10px;
  border-radius: 22px;
}
.bar .who {
  font: 500 20px var(--serif);
  padding: 8px 16px;
  min-width: 0;
  max-width: 35%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.room button:hover,
.room a:hover,
.room .missing {
  color: var(--accent);
}
.scene-wipe {
  pointer-events: none;
  position: absolute;
  inset: 0 auto 0 0;
  width: 250%;
  z-index: 1;
  background: linear-gradient(
    90deg,
    transparent,
    #131328 15%,
    #17182d 85%,
    transparent
  );
  transform: translateX(-100%);
}
.actor.changing {
  opacity: 0;
  pointer-events: none;
}
.actor.offstage {
  visibility: hidden;
  pointer-events: none;
}
.actor {
  transition: opacity 0.42s ease;
  transform-origin: 50% 100%;
  transform: translate3d(var(--walk-x, 0px), var(--walk-y, 0px), 0)
    scale(var(--walk-scale, 1));
  container-type: size;
  height: calc(100% - 121px);
  margin-top: 43px;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  width: 100%;
  position: relative;
}
.actor :deep(.live),
.actor :deep(.viewer) {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
  place-items: center;
  overflow: hidden;
}
.actor :deep(.viewer canvas) {
  width: 100%;
  height: 100%;
  max-height: none;
  object-fit: contain;
  min-height: 0;
}
.scene-foreground {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.composer {
  width: min(760px, 91%);
  position: absolute;
  bottom: 22px;
  display: grid;
  gap: 9px;
  justify-items: center;
  z-index: 1;
}
form {
  width: 100%;
  padding: 7px 8px 7px 20px;
  border-radius: 30px;
  background: #15152de3;
}
.composer form:focus-within {
  background: #1b1b35f2;
}
form input {
  border: 0;
  background: none;
  margin: 0;
  min-width: 0;
  padding: 8px 0;
  font-size: 16px;
}
.room .send {
  background: var(--accent);
  color: #392638;
  border-radius: 50%;
  padding: 11px;
  flex: none;
}
.line,
[role="alert"] {
  padding: 12px 22px;
  max-width: 100%;
  max-height: 22vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.75;
}
.life-task {
  font-size: 13px;
  color: var(--accent);
  margin: 12px 18px 3px;
}
.life-task progress {
  display: block;
  width: 100%;
  height: 5px;
  accent-color: var(--accent);
  margin-top: 7px;
}
.journal {
  background: #17182af5;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--line);
}
.journal-title {
  justify-content: space-between;
  padding: 16px 18px;
  border-bottom: 1px solid var(--line);
}
h2 {
  font: 500 18px var(--serif);
}
.journal-title label {
  cursor: pointer;
  color: var(--muted);
  font-size: 13px;
}
.journal-title input {
  width: auto;
  margin: 0;
  accent-color: var(--accent);
}
.records {
  flex: 1;
  overflow: auto;
  padding: 18px 20px 36px;
  scrollbar-width: thin;
}
article {
  display: flex;
  align-items: flex-start;
  flex-direction: column;
  gap: 5px;
  margin: 0 0 19px;
}
article p {
  background: #26283f;
  padding: 10px 14px;
  border-radius: 3px 16px 16px;
  max-width: 94%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
small {
  color: var(--muted);
  font-size: 12px;
}
small button {
  padding: 1px !important;
  display: flex;
}
.user {
  align-items: flex-end;
}
.user p {
  background: #ffcfaa;
  color: #392323;
  border-radius: 16px 3px 16px 16px;
}
.thought p {
  border: 1px dashed #c4b5fc50;
  background: #8782c40d;
  color: #cdc9e6;
}
.system {
  color: var(--muted);
  font-size: 12px;
  text-align: center;
  margin: 12px auto 20px;
  overflow-wrap: anywhere;
}
.system svg {
  vertical-align: middle;
}
.system a {
  display: block;
  text-decoration: underline;
  padding: 2px;
}
.mobile {
  display: none;
}
.room.collapsed {
  --journal-width: 0px;
}
.room .journal-toggle {
  position: absolute;
  top: 50%;
  right: var(--journal-width);
  transform: translateY(-50%);
  z-index: 5;
  width: 32px;
  height: 66px;
  padding: 0;
  border-radius: 16px 0 0 16px;
  border: 1px solid #ffffff36;
  border-right: 0;
  background: #22243def;
  color: var(--accent);
  box-shadow: -4px 3px 12px #0c0d242e;
}
.room .journal-toggle:hover {
  background: var(--light);
}
.journal-toggle svg {
  width: 22px;
  height: 22px;
  stroke-width: 2.4;
}
.collapsed .journal-toggle svg {
  transform: rotate(180deg);
}
@media (max-width: 820px) {
  .room {
    --journal-width: min(425px, calc(100% - 36px));
    display: block;
  }
  .conversation-scene {
    height: 100%;
  }
  .journal {
    position: absolute;
    inset: 0 0 0 auto;
    width: var(--journal-width);
    z-index: 4;
  }
  .room .journal-toggle {
    width: 36px;
  }
  .mobile {
    display: flex;
  }
  .bar {
    padding: 10px;
  }
  .actor {
    margin-top: 60px;
    height: calc(100% - 144px);
  }
  .bar .who {
    font-size: 16px;
    padding: 8px;
  }
}
</style>
