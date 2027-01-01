import {
  facingAt,
  sampleObject,
} from "../../../../../src/modules/world/object-motion.mjs";
import {
  farEdge,
  type Ground,
} from "../../../../../src/modules/world/ground.mjs";
import { heightAt } from "../../../../../src/modules/world/spatial.mjs";
import { daylight } from "../../../../../src/modules/world/daylight.mjs";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type Ref,
} from "vue";
import type { IdleRoom } from "../../../../../src/modules/avatar/motion/leisure.mjs";
export type Particles = {
  kind: string;
  color: string;
  speed: number;
  density: number;
  until?: number;
  seconds?: number;
};
export type Stage = {
  held: { id: string; name: string } | null;
  away: string | null;
  phase: string | null;
  items: { id: string; name: string }[];
};
export type SceneClock = {
  now: number;
  rate?: number;
  zone: string;
  userZone: string;
  local: string;
  period: string;
  override: string | null;
  offset: string;
  received: number;
};
export function sceneNow(clock?: SceneClock, at = performance.now()) {
  return clock
    ? clock.now + Math.max(0, at - clock.received) * (clock.rate ?? 1)
    : Date.now();
}
export function roomFrame(scene?: World, room?: IdleRoom) {
  const points = scene?.anchors,
    state = scene?.objectState;
  if (
    !room ||
    room.location !== scene?.location ||
    !points?.center ||
    !state ||
    scene.dimension !== "2d" ||
    scene.asleep
  )
    return;
  const stamp = sceneNow(scene.clock);
  const frame = sampleObject(state, stamp);
  const [cx, , cz] = points.center;
  const [x, , z] = frame.position;
  const far = points.window ?? points.far;
  const depth =
    far && cz > far[2] ? Math.min(1, Math.max(0, (cz - z) / (cz - far[2]))) : 0;
  const origin = room.startX ?? 0;
  const axis = cx + depth * ((far?.[0] ?? cx) - cx);
  const side = x < axis ? 0 : 1;
  const endpoint = side ? points.right : points.left;
  const span = Math.max(0.1, Math.abs((endpoint?.[0] ?? cx) - cx));
  const window = points.window ? room.window : undefined;
  const middle = origin + depth * ((window?.x ?? origin) - origin);
  const scale =
    1 + depth * ((window?.scale ?? 1 - (room.depth ?? 0) / room.height) - 1);
  return {
    x:
      middle +
      (room.range[side] - middle) *
        Math.min(1, Math.abs(x - axis) / span) *
        0.78,
    y: depth * (window?.y ?? -(room.depth ?? 0)),
    scale,
    mode: frame.moving ? "crossing" : depth > 0.98 ? "distant" : undefined,
    direction: facingAt(frame.yaw),
    walking: frame.moving,
    elapsed:
      frame.moving && state.motion
        ? Math.max(0, (stamp - state.motion.start) / 1000)
        : 0,
  };
}
export const deviceZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export type Prop = {
  style?: { name?: string };
  mounted?: { heightM: number; elevationM: number };
  metric?: { heightM: number; contact: number; X: number; Z: number };
  contactY?: number;
  support?: string;
  layerOverride?: boolean;
  furnitureId?: number;
  orientation?: string;
  local?: boolean;
  name: string;
  uid: string;
  index: number;
  motion: string;
  depth: "front" | "back";
  src: number[];
  x: number;
  y: number;
  height: number;
  asset?: string;
  rate: number;
  on: boolean;
};
export type WorldNotice = {
  startedAt?: number;
  countdown?: boolean;
  show?: import("./fireworks").FireworkShow;
  fact: string;
  room: string;
  scope: "world" | "local" | "cast";
  until: number;
  effect?: "fireworks" | "fireflies" | "petals";
};
export type World = {
  cameraProgram?: import("./cameraDirector").CameraProgram;
  saveId: number;
  lightsOff?: boolean;
  lightKey?: string;
  anchors?: Record<
    string,
    import("../../../../../src/modules/world/object-motion.mjs").Point
  >;
  roomValues?: import("../../../../../src/modules/world/object-motion.mjs").ObjectState["values"];
  selected?: { id: string; entry: string; name: string } | null;
  companions?: (Pick<
    import("./community").Member,
    "id" | "name" | "room" | "state" | "gesture" | "impulse" | "asleep" | "life"
  > & { contact: import("./community").Town["contacts"][number] })[];
  outings?: { id: string; name: string }[];

  shared?: {
    life?: import("./community").Member["life"];
    notices?: WorldNotice[];
    crowd?: import("./crowd").Crowd;
    atHome?: boolean;
    gesture?: { id: string; at: number; private?: boolean };
    impulse?: import("./community").Member["impulse"];
    room: string;
    nearby: string[];
    travelTo?: string;
  };
  sceneVersion?: string;
  objectState?: import("../../../../../src/modules/world/object-motion.mjs").ObjectState & {
    serverNow: number;
  };
  fixtures?: import("../../../../../src/modules/world/object-motion.mjs").Fixture[];
  dimension?: "2d" | "3d";
  form?: "2d" | "3d";
  skinId?: string;
  wearing?: string;
  wardrobe?: { name: string; pieces: Record<string, string | null> }[];
  moon?: boolean;
  extensions?: {
    conditions: Record<string, number>;
    senses: { id: string; text: string }[];
    labels: Record<string, string>;
    metrics: Record<string, Record<string, number>>;
  };
  canDiagnose?: boolean;
  transition?: { outMs?: number; inMs?: number };
  repairMessage?: string;
  facing?: "front" | "right" | "back" | "left";
  destination?: string;
  layered?: boolean;
  whole?: string;
  stance?: string;
  rear?: { id: string; frames: number[][] } | null;
  profile?: { id: string; frames: number[][] } | null;
  sheets?: { id: string; frames: number[][] }[];
  viewJob?: { working: boolean; phase: string };
  route?: import("../../../../../src/modules/world/route.mjs").Route;
  clock: SceneClock;
  actorPlace?: string;
  fit?: { face?: number; arms?: number; legs?: number };
  bond?: { score: number; stage: string; reason: string; delta: number };
  asleep?: boolean;
  continuous?: boolean;
  sleepAfter?: number;
  sleepImage?: boolean;
  sleepPending?: boolean;
  nature?: {
    season: string;
    wind: number;
    sky?: string;
    cloudSpeed?: number;
    drift?: number;
    gust?: number;
    overcast?: number;
    mist?: number;
    intensity?: number;
    lit: number;
    phase: number;
    moonVisible: boolean;
  };
  stage?: Stage;
  location: string;
  idle: string;
  auto: boolean;
  weather: string;
  local?: boolean;
  currentCityId?: number;
  userCityId?: number;
  currentRegion?: string;
  currentCity?: string;
  userCity?: string;
  followsUser: boolean;
  weatherData?: {
    city: string;
    region: string;
    zone: string;
    label: string;
    temp: number;
    feels: number | null;
    change: number | null;
    low: number | null;
    high: number | null;
    localTime: string;
    stale: boolean;
    windMs: number | null;
    direction?: string | null;
    gustMs?: number | null;
    humidity?: number | null;
    cloud?: number | null;
    pressureHpa?: number | null;
    visibilityKm?: number | null;
    precipitationMm?: number | null;
    intervalMinutes?: number | null;
    hours: {
      time: string;
      temp: number;
      label: string;
      rainChance?: number | null;
      windMs?: number | null;
    }[];
  } | null;
  wakeAfter: number | null;
  weatherAfter: number | null;
  fx: Particles | null;
  preparing?: boolean;
  job: {
    retryable?: boolean;
    name: string;
    error?: string;
    phase: string;
  } | null;
  locations: { name: string; id: string }[];
  place: {
    name: string;
    description: string;
    spatial?: import("../../../../../src/modules/world/spatial.mjs").Spatial;
    actorM?: number;
    ground?: Ground;
    floor: number;
    height: number;
    indoor: boolean;
    layers?: { sky: number[][]; water: number[][]; trees: number[][] };
    seasons?: string[];
    plate?: string;
    road?: number;
    library?: Prop[];
    revision?: number;
    objects?: Prop[];
    canRestore?: boolean;
    original?: boolean;
    fixed?: string[];
    omitted?: string[];
    walk: number[];
    depth?: import("../../../../../src/modules/world/depth.mjs").Depth;
    sceneId?: string;
    skyline?: { horizon: number; balcony?: boolean };
    windows: number[][];
    weather: string[];
    ambient: Particles;
  };
};
export const backgroundUrl = (url: string, world: World) => {
  if (world.place.plate && !world.asleep)
    return "/stage/kits/" + world.place.plate + ".png";
  if (world.sleepImage) return url + "/sleep-image";
  if (world.place.sceneId) return url + "/" + world.place.sceneId;
  if (["bedroom", "bathroom", "kitchen"].includes(world.location))
    return "/stage/" + world.location + ".png";
  if (world.location === "home") return "/stage/living.png";
  const season = world.nature?.season;
  return (
    url +
    "/" +
    world.location +
    (season && world.place.seasons?.includes(season) ? "?season=" + season : "")
  );
};
export function roomEnvironment(
  id: string,
  enabled: Ref<boolean>,
  idle: (ongoing: boolean) => boolean,
  wake: (ongoing: boolean) => Promise<void>,
) {
  const url = "/api/profiles/" + id + "/world";
  const world = ref<World>(),
    open = ref(false),
    paused = ref(false),
    continuous = computed(() => world.value?.continuous === true),
    switchingThought = ref(false),
    quiet = ref(false),
    error = ref("");
  const tick = ref(performance.now());
  let ticker = 0,
    elapsedTicks = 0;
  const localClock = computed(() => {
    const clock = world.value?.clock;
    if (!clock) return;
    const date = new Date(sceneNow(clock, tick.value));
    const zone = clock.zone;
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("zh-CN", { timeZone: zone, ...options }).format(
        date,
      );
    return {
      time: format({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
      date: format({ month: "long", day: "numeric", weekday: "short" }),
      period: daylight(date, zone).phase,
      offset:
        format({ timeZoneName: "longOffset", hour: "numeric" }).match(
          /GMT[+\-:\d]*/,
        )?.[0] ?? clock.offset,
    };
  });
  const layout = ref<IdleRoom>(),
    actor = ref<HTMLElement>(),
    actorStyle = ref<Record<string, string>>({});
  let timer = 0,
    request = 0,
    disposed = false;
  let drift = { x: 0, y: 0, mode: "" };
  function foot() {
    const p = layout.value?.projection;
    if (!p) return;
    return {
      x: (p.w / 2 + drift.x - p.x) / p.iw,
      y: (p.floor + drift.y - p.y) / p.ih,
    };
  }
  function position() {
    const room = layout.value;
    if (!room || room.location !== world.value?.location) return;
    const { x, y, mode } = drift;
    const pane = room.window;
    return {
      location: room.location,
      foot: foot(),
      mode,
      quiet: quiet.value || paused.value,
      visibleWindow: !!pane,
      back: y < -room.height * 0.045,
      atWindow:
        !!pane &&
        Math.abs(x - pane.x) < 3 &&
        Math.abs(y - pane.y) < 3 &&
        (mode === "distant" || y < -4),
      x:
        Math.round(
          (100 * x) / Math.max(1, Math.abs(room.range[x < 0 ? 0 : 1])),
        ) / 100,
    };
  }
  function move(x: number, y = 0, scale = 1, mode = "") {
    const p = layout.value?.projection,
      g = world.value?.place.ground;
    const scene = world.value?.place;
    if (p && g?.camera && scene?.spatial) {
      const u = (p.w / 2 + x - p.x) / p.iw,
        v = (p.floor + y - p.y) / p.ih;
      scale = heightAt(g.camera, u, v, scene.spatial.actorM) / scene.height;
    }
    if (p && g && !g.camera)
      y = Math.max(
        y,
        p.y + (farEdge(g, (p.w / 2 + x - p.x) / p.iw) + 0.018) * p.ih - p.floor,
      );
    drift = { x, y, mode };
    actor.value?.style.setProperty("--walk-y", y + "px");
    actor.value?.style.setProperty("--walk-scale", String(scale));
    actor.value?.style.setProperty("--walk-x", x + "px");
  }
  function schedule(data: World) {
    window.clearTimeout(timer);
    if (disposed || document.hidden) return;
    const due = data.wakeAfter ?? Infinity;
    const state = data.objectState;
    const delay = Math.min(
      state?.motion && state.motion.end > state.serverNow
        ? (state.motion.end - state.serverNow) / (data.clock.rate ?? 1)
        : Infinity,
      data.shared?.life?.activity ? 600 : data.shared ? 1500 : 3500,
      data.sleepPending
        ? 3500
        : data.asleep
          ? data.sleepAfter || 30000
          : Infinity,
      data.preparing ? 1000 : Infinity,
      data.viewJob?.working ||
        (data.job && !data.job.error) ||
        data.stage?.phase
        ? 2500
        : Infinity,
      data.weatherAfter ?? Infinity,
      data.preparing || data.asleep || paused.value || !enabled.value
        ? Infinity
        : due,
    );
    if (!Number.isFinite(delay)) return;
    timer = window.setTimeout(
      async () => {
        if (disposed || document.hidden) return;
        if (
          !data.preparing &&
          !data.asleep &&
          !paused.value &&
          enabled.value &&
          due <= delay
        ) {
          if (!idle(continuous.value)) {
            void refreshSoon();
            return;
          }
          await wake(continuous.value);
        }
        if (!disposed) void refresh();
      },
      Math.max(1000, delay + 100),
    );
  }
  function refreshSoon() {
    timer = window.setTimeout(() => refresh(), continuous.value ? 1200 : 10000);
  }
  const veil = ref<HTMLElement>();
  let wipe: Animation | undefined;
  let pending: World | undefined, switching: Promise<void> | undefined;
  async function display() {
    while (pending && !disposed) {
      const target: World = pending;
      pending = undefined;
      const layer = veil.value;
      const changed =
        !!world.value &&
        (world.value.asleep !== target.asleep ||
          backgroundUrl(url, world.value) !== backgroundUrl(url, target));
      const animate =
        target.dimension !== "3d" &&
        world.value?.dimension !== "3d" &&
        changed &&
        layer &&
        !document.hidden &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (animate) {
        const next = new Image();
        next.src = backgroundUrl(url, target);
        await next.decode();
        if (disposed) return;
        if (pending) continue;
        wipe = layer.animate(
          [
            { transform: "translateX(-100%)" },
            { transform: "translateX(-30%)" },
          ],
          {
            duration: target.transition?.outMs ?? 390,
            easing: "ease-in-out",
            fill: "forwards",
          },
        );
        await wipe.finished.catch(() => {});
      }
      if (disposed) return;
      if (changed) move(0);
      world.value = target;
      if (animate) {
        await nextTick();
        if (disposed) return;
        wipe?.cancel();
        wipe = layer.animate(
          [{ transform: "translateX(-30%)" }, { transform: "translateX(40%)" }],
          { duration: target.transition?.inMs ?? 420, easing: "ease-in-out" },
        );
        await wipe.finished.catch(() => {});
        wipe = undefined;
      }
    }
  }
  async function refresh(location?: string, command?: Record<string, unknown>) {
    const n = ++request;
    try {
      const zone = deviceZone();
      const started = performance.now();
      if (!location && world.value?.clock?.userZone !== zone)
        location = "?clock";
      const r = await fetch(
        url +
          (location?.startsWith("?")
            ? location
            : location
              ? "/" + location
              : ""),
        {
          method: location ? "POST" : "GET",
          body: command ? JSON.stringify(command) : undefined,
          headers: {
            "X-User-Time-Zone": zone,
            "X-Stage-Visible": document.hidden ? "0" : "1",
          },
        },
      );
      if (
        !r.ok &&
        (location?.startsWith("?local-weather=") ||
          location === "repair-turn" ||
          location === "arrange")
      ) {
        const details = await r.json();
        if (!disposed && n === request) {
          error.value = details.error || "未能更新场景。";
          if (world.value) schedule(world.value);
        }
        return;
      }
      if (!r.ok) throw Error();
      const data: World = await r.json();
      if (disposed || n !== request) return;

      const end = performance.now();
      data.clock.received = end - Math.min(500, (end - started) / 2);
      tick.value = end;
      pending = data;
      switching ??= display().finally(() => {
        switching = undefined;
      });
      await switching;
      if (disposed || n !== request) return;
      error.value = data.job?.error || "";
      schedule(data);
    } catch {
      if (!disposed && n === request) {
        error.value = "暂时无法读取场景。";
        timer = window.setTimeout(() => refresh(), 30000);
      }
    }
  }
  function onVisibility() {
    if (document.hidden) clearTimeout(timer);
    else void refresh();
  }
  async function setContinuous(on: boolean) {
    if (switchingThought.value) return;
    switchingThought.value = true;
    clearTimeout(timer);
    try {
      if (on) paused.value = false;
      await refresh("?continuous=" + (on ? "1" : "0"));
      if (continuous.value !== on) await refresh();
      if (continuous.value !== on)
        error.value = "持续思考开关未更新，请检查网络连接。";
    } finally {
      switchingThought.value = false;
    }
  }
  watch([enabled, paused], () => {
    clearTimeout(timer);
    if (switchingThought.value) return;
    if (paused.value && continuous.value) {
      void setContinuous(false);
      return;
    }
    if (world.value) void refresh();
  });
  onMounted(() => {
    ticker = window.setInterval(() => {
      if (document.hidden) return;
      const now = performance.now();
      if (
        Math.floor(sceneNow(world.value?.clock, now) / 60000) !==
        Math.floor(sceneNow(world.value?.clock, tick.value) / 60000)
      )
        tick.value = now;
      if (
        ++elapsedTicks % 30 === 0 &&
        world.value &&
        world.value.clock.userZone !== deviceZone()
      )
        void refresh();
    }, 1000);
    document.addEventListener("visibilitychange", onVisibility);
    void refresh();
  });
  onBeforeUnmount(() => {
    disposed = true;
    wipe?.cancel();
    window.clearInterval(ticker);
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  });
  return {
    world,
    localClock,

    veil,
    open,
    quiet,
    paused,
    continuous,
    setContinuous,
    switchingThought,
    error,
    layout,
    actor,
    actorStyle,
    refresh,
    move,
    position,
    foot,
    url,
  };
}

export type Environment = Pick<
  World,
  | "saveId"
  | "auto"
  | "weather"
  | "local"
  | "currentCityId"
  | "userCityId"
  | "currentRegion"
  | "currentCity"
  | "userCity"
  | "followsUser"
  | "weatherData"
  | "nature"
  | "fx"
> & { clock: Omit<SceneClock, "received"> };
