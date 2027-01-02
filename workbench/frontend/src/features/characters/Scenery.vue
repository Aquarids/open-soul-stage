<script setup lang="ts">
import {
  splitBackdrop,
  drawDistance,
} from "../../../../../src/modules/world/depth.mjs";
import {
  nextTick,
  onMounted,
  onBeforeUnmount,
  watch,
  ref,
  computed,
} from "vue";
import {
  sceneNow,
  backgroundUrl,
  type World,
  type Particles,
} from "./environment";
import {
  daylight,
  visibleAmbient,
} from "../../../../../src/modules/world/daylight.mjs";
import {
  samplePath,
  validFoot,
} from "../../../../../src/modules/world/spatial.mjs";
import { modelBox } from "../../../../../src/modules/avatar/motion/model-space.mjs";
import { photoSize, type PaintActor } from "./photo";
import type { VideoFrameSink } from "./videoRecording";
import { paintNature } from "./nature";
import {
  inFront,
  farEdge,
  windowContact,
} from "../../../../../src/modules/world/ground.mjs";
import { cloudBank } from "./clouds";
const drawSky = cloudBank();
import { rainSound } from "./rain";
import type { IdleRoom } from "../../../../../src/modules/avatar/motion/leisure.mjs";
const props = defineProps<{
  world: World;
  url: string;
  quiet: boolean;
  recordFrame?: VideoFrameSink;
  paintActor?: PaintActor;
  foreground?: HTMLCanvasElement;
  foot: () => { x: number; y: number } | undefined;
}>();
const emit = defineEmits<{
  layout: [room: IdleRoom, style: Record<string, string>];
}>();
const photo = ref<HTMLImageElement>(),
  canvas = ref<HTMLCanvasElement>();
const background = computed(() => backgroundUrl(props.url, props.world));
import { bounds, drawProp, sourceUrl, pavement } from "./scene-layers";
import { routeAt } from "../../../../../src/modules/world/route.mjs";
let separation: ReturnType<typeof splitBackdrop>,
  distance: HTMLImageElement | undefined;
function separate() {
  const base = photo.value;
  if (
    !base?.complete ||
    !base.naturalWidth ||
    base.currentSrc !== new URL(background.value, document.baseURI).href
  )
    return;
  separation = splitBackdrop(
    (w, h) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    },
    base,
    props.world.place,
    distance?.naturalWidth ? distance : undefined,
  );
}
watch(
  () =>
    JSON.stringify([
      background.value,
      props.world.location,
      props.world.place.depth,
      props.world.place.windows,
      props.world.place.skyline,
    ]),
  () => {
    separation = undefined;
    distance = undefined;
    if (props.world.place.depth?.separate) {
      const img = new Image();
      distance = img;
      img.onload = () => {
        if (distance === img) separate();
      };
      img.src = props.url + "/" + props.world.location + "?layer=distance";
    }
    void nextTick(separate);
  },
  { immediate: true },
);
const items = new Map<string, HTMLImageElement>();
watch(
  () =>
    JSON.stringify(
      props.world.place.objects?.map((o) =>
        sourceUrl(props.url, props.world.location, o),
      ),
    ),
  () => {
    const keep = new Set<string>();
    for (const o of props.world.place.objects ?? []) {
      const key = sourceUrl(props.url, props.world.location, o);
      keep.add(key);
      if (items.has(key)) continue;
      const image = new Image();
      image.onload = () => {
        if (items.get(key) === image) position();
      };
      image.src = key;
      items.set(key, image);
    }
    for (const key of items.keys()) if (!keep.has(key)) items.delete(key);
  },
  { immediate: true },
);
function drawItems(
  c: CanvasRenderingContext2D,
  depth: "front" | "back",
  t: number,
) {
  const w = props.world,
    offset = routeAt(w.route, sceneNow(w.clock)).offset;
  const feet = props.foot()?.y ?? w.place.floor;
  for (const o of [...(w.place.objects ?? [])].sort(
    (a, b) => (a.contactY ?? a.y) - (b.contactY ?? b.y),
  )) {
    const img = items.get(sourceUrl(props.url, w.location, o));
    if (
      !img?.naturalWidth ||
      (inFront(o, feet, w.place.ground, props.foot()?.x) ? "front" : "back") !==
        depth
    )
      continue;
    drawProp(
      c,
      img,
      o,
      viewport,
      offset,
      t,
      reduceMotion.matches
        ? 0
        : ((w.nature?.wind ?? 1) +
            (w.nature?.gust ?? 0) * Math.pow(Math.sin(t * 0.73), 8)) *
            (w.place.indoor ? 0.15 : 1),
      light.day,
      w.place.indoor ? undefined : w.nature?.season,
    );
  }
}
let viewport = { w: 0, h: 0, x: 0, y: 0, iw: 0, ih: 0 },
  observer: ResizeObserver,
  frame = 0,
  last = 0;
const audio = rainSound();
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
function position() {
  const bg = photo.value,
    layer = canvas.value;
  if (!layer || !bg?.naturalWidth) return;
  const w = layer.clientWidth,
    h = layer.clientHeight;
  if (!w || !h) return;
  const place = props.world.place;
  const space = !props.world.asleep ? place.spatial : undefined;
  const factor = space
      ? h / bg.naturalHeight
      : Math.max(w / bg.naturalWidth, h / bg.naturalHeight),
    iw = bg.naturalWidth * factor,
    ih = bg.naturalHeight * factor;
  const anchor = space
    ? (space.path[0][0] + space.path[space.path.length - 1][0]) / 2
    : 0.5;
  const x =
      space && w < iw
        ? Math.max(w - iw, Math.min(0, w / 2 - anchor * iw))
        : (w - iw) * (props.world.asleep ? 0.34 : 0.5),
    y = (h - ih) * (props.world.asleep ? 0.47 : 0.83);
  viewport = { w, h, iw, ih, x, y };
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (
    layer.width !== Math.round(w * dpr) ||
    layer.height !== Math.round(h * dpr)
  ) {
    layer.width = Math.round(w * dpr);
    layer.height = Math.round(h * dpr);
    layer.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  Object.assign(
    bg.style,
    space
      ? { left: x + "px", top: y + "px", width: iw + "px", height: ih + "px" }
      : { left: "", top: "", width: "", height: "" },
  );
  if (space && place.ground) {
    const a = samplePath(space, 0),
      b = samplePath(space, 1),
      floor = y + a.y * ih,
      height = a.height * ih;
    const startX = x + a.x * iw - w / 2,
      endX = x + b.x * iw - w / 2;
    function limit(dir: number) {
      let dx = startX;
      while (
        Math.abs(dx + dir * 3) < w / 2 - height * 0.12 &&
        validFoot(
          space!.camera,
          place.ground!.edge,
          place.objects ?? [],
          (dx + dir * 3 + w / 2 - x) / iw,
          a.y,
        )
      )
        dx += dir * 3;
      return dx;
    }
    const box = modelBox(w / 2, floor, height),
      H = box.viewHeight;
    emit(
      "layout",
      {
        location: props.world.location,
        revision: place.revision,
        spatial: space,
        startX,
        projection: { w, x, y, iw, ih, floor },
        height,
        idle: props.world.idle,
        destination: props.world.destination,
        depth: 0,
        range: [limit(-1), limit(1)],
        windowDirection: Math.sign(endX - startX) || 1,
        window: place.windows.length
          ? {
              x: endX,
              y: (b.y - a.y) * ih,
              scale: b.height / a.height,
              sign: Math.sign(endX - startX) || 1,
            }
          : undefined,
      },
      {
        height: H + "px",
        marginTop: box.viewTop + "px",
        transformOrigin: "50% " + 100 * box.pivot + "%",
        "--shadow-bottom": (1 - box.pivot - 0.02) * 100 + "%",
        width: Math.max(w, H * 0.8) + "px",
        marginLeft: Math.min(0, (w - H * 0.8) / 2) + "px",
      },
    );
    return;
  }
  const floor = Math.min(h - 74, Math.max(0.55 * h, y + place.floor * ih));
  const height = Math.min(
    floor - (w < 550 ? 57 : 42),
    w * 1.24,
    place.height * ih,
  );
  const available = Math.max(0, w / 2 - height * 0.27 - 12);
  const left = Math.min(
    0,
    Math.max(-available, x + place.walk[0] * iw - w / 2),
  );
  const right = Math.max(
    0,
    Math.min(available, x + place.walk[1] * iw - w / 2),
  );
  const pane = place.windows
    .filter(([l, , r]) => x + iw * r > 0 && x + iw * l < w)
    .sort((a, b) => b[3] - a[3])[0];
  const glass = pane ? x + (iw * (pane[0] + pane[2])) / 2 - w / 2 : 0;
  const preferred = Math.max(
    left,
    Math.min(right, glass + (glass > 0 ? -1 : 1) * height * 0.18),
  );
  const screenX = (dx: number) => (dx + w / 2 - x) / iw;
  const targetX =
    pane && place.ground
      ? x +
        iw *
          windowContact(
            screenX(preferred),
            screenX(left),
            screenX(right),
            farEdge(place.ground, screenX(preferred)) + 0.025,
            (0.082 * height) / iw,
            (place.objects ?? []).flatMap((o) => {
              const img = items.get(
                sourceUrl(props.url, props.world.location, o),
              );
              return img?.naturalWidth
                ? [{ ...o, width: bounds(o, img, viewport).w / iw }]
                : [];
            }),
          ) -
        w / 2
      : preferred;
  const distance = pane
    ? Math.min(
        height * 0.31,
        Math.max(
          0,
          floor -
            y -
            ih *
              ((place.ground
                ? farEdge(place.ground, (targetX + w / 2 - x) / iw)
                : 0.5) +
                0.025),
        ),
        Math.max(height * 0.12, floor - (y + ih * pane[3] + height * 0.07)),
      )
    : 0;
  const targetScale = Math.min(
    1,
    Math.max(
      0.55,
      Math.min(
        1 - (distance / height) * 0.83,
        (floor - distance - 48) / height,
      ),
    ),
  );

  emit(
    "layout",
    {
      location: props.world.location,
      projection: { w, x, y, iw, ih, floor },
      destination: props.world.destination,
      idle: props.world.idle,
      height,
      depth: Math.min(
        0.1 * height,
        Math.max(0, (place.floor - 0.69) * ih * 0.55),
      ),
      range: [left, right],
      window: pane
        ? {
            x: targetX,
            y: -distance,
            scale: targetScale,
            sign: targetX <= glass ? 1 : -1,
          }
        : undefined,
      windowDirection: pane
        ? x + (iw * (pane[0] + pane[2])) / 2 > w / 2
          ? 1
          : -1
        : 0,
    },
    { height: height + "px", marginTop: floor - height + "px" },
  );
}
const points = Array.from({ length: 2200 }, () => ({
  x: Math.random(),
  y: Math.random(),
  r: 0.4 + Math.random() * 0.6,
  v: 0.55 + Math.random() * 0.85,
  a: Math.random() * 6.28,
}));
const mod = (v: number, n: number) => ((v % n) + n) % n;
function particles(c: CanvasRenderingContext2D, p: Particles, t: number) {
  if (
    !p ||
    p.kind === "none" ||
    (p.until && p.until <= sceneNow(props.world.clock))
  )
    return;
  const { w, h } = viewport;
  const count = Math.min(130, Math.floor(p.density * ((w * h) / 6800 + 22)));
  const falling = p.kind === "petals" || p.kind === "leaves";
  c.save();
  c.fillStyle = p.color;
  c.strokeStyle = p.color;
  for (const m of points.slice(0, count)) {
    const speed = t * p.speed * m.v;
    const x =
      mod(
        m.x * w +
          Math.sin(m.a + speed * 0.81) * 26 +
          speed * (falling ? 30 : 5),
        w + 22,
      ) - 11;
    const y =
      mod(
        m.y * h +
          speed * (falling ? 50 : p.kind === "bubbles" ? -58 : -12) +
          Math.cos(m.a + speed) * 18,
        h + 30,
      ) - 15;
    c.save();
    c.translate(x, y);
    c.globalAlpha =
      (0.47 + 0.29 * Math.sin(m.a + t * 1.7)) *
      m.r *
      (p.until
        ? Math.min(1, (p.until - sceneNow(props.world.clock)) / 900)
        : 1);
    c.beginPath();
    if (falling) {
      c.rotate(speed + m.a);
      c.ellipse(
        0,
        0,
        (p.kind === "leaves" ? 8 : 5) * m.r,
        1 + Math.abs(Math.cos(speed)) * 2,
        0,
        0,
        Math.PI * 2,
      );
      c.fill();
    } else if (p.kind === "sparkles") {
      const r = m.r * 6;
      for (let i = 0; i < 8; i++) {
        const size = i % 2 ? r * 0.23 : r;
        c.lineTo(
          size * Math.cos((i * Math.PI) / 4),
          size * Math.sin((i * Math.PI) / 4),
        );
      }
      c.fill();
    } else if (p.kind === "hearts") {
      c.scale(m.r, m.r);
      c.moveTo(0, 6);
      c.bezierCurveTo(-13, -2, -4, -10, 0, -4);
      c.bezierCurveTo(4, -10, 13, -2, 0, 6);
      c.fill();
    } else if (p.kind === "bubbles") {
      c.arc(0, 0, 10 * m.r, 0, Math.PI * 2);
      c.stroke();
    } else {
      if (p.kind === "fireflies") {
        c.shadowBlur = 11;
        c.shadowColor = p.color;
      }
      c.arc(0, 0, (p.kind === "fireflies" ? 2.5 : 1.55) * m.r, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
  c.restore();
}
let zone = props.world.clock.zone,
  light = daylight(new Date(sceneNow(props.world.clock)), zone),
  minute = -1;
function illuminate(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  indoor: boolean,
) {
  const current = Math.floor(sceneNow(props.world.clock) / 60000);
  if (current !== minute || zone !== props.world.clock.zone) {
    zone = props.world.clock.zone;
    light = daylight(new Date(sceneNow(props.world.clock)), zone);
    minute = current;
  }
  const { day, gold } = light;
  const clear = props.world.weather === "clear";
  const wash = c.createLinearGradient(0, 0, 0, h);
  const bright = day * (clear ? 1 : 0.68);
  if (indoor) {
    wash.addColorStop(0, `rgba(186,219,255,${bright * 0.2})`);
    wash.addColorStop(0.7, `rgba(255,229,187,${bright * 0.09})`);
    wash.addColorStop(1, `rgba(255,178,102,${gold * 0.12})`);
  } else {
    wash.addColorStop(0, `rgba(9,20,59,${(1 - day) * 0.68})`);
    const sky = c.createLinearGradient(0, 0, 0, h * 0.68);
    sky.addColorStop(0, `rgba(130,201,255,${bright * 0.37})`);
    sky.addColorStop(1, "rgba(225,245,255,0)");
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    wash.addColorStop(0.65, `rgba(34,39,81,${(1 - day) * 0.43})`);
    wash.addColorStop(1, `rgba(12,17,46,${(1 - day) * 0.61})`);
  }
  c.fillStyle = wash;
  c.fillRect(0, 0, w, h);
  if (gold > 0) {
    const glow = c.createRadialGradient(
      w * (light.phase === "清晨" ? 0.25 : 0.74),
      h * 0.38,
      0,
      w * 0.5,
      h * 0.46,
      w * 0.84,
    );
    glow.addColorStop(0, `rgba(255,151,85,${gold * (clear ? 0.4 : 0.23)})`);
    glow.addColorStop(1, "rgba(231,120,93,0)");
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
  }
}
function compose(paint?: PaintActor) {
  const bg = photo.value,
    layer = canvas.value,
    { w, h } = viewport;
  if (
    !bg?.complete ||
    !bg.naturalWidth ||
    !layer ||
    !w ||
    !h ||
    bg.currentSrc !== new URL(background.value, document.baseURI).href
  )
    return null;
  const out = document.createElement("canvas"),
    ratio = Math.min(1, 960 / Math.max(w, h));
  if (paint) Object.assign(out, photoSize(w, h));
  else {
    out.width = Math.round(w * ratio);
    out.height = Math.round(h * ratio);
  }
  const ctx = out.getContext("2d")!;
  ctx.scale(out.width / w, out.height / h);
  paintLayers(ctx, bg, layer, paint);
  return out;
}
function paintLayers(
  ctx: CanvasRenderingContext2D,
  bg: HTMLImageElement,
  layer: HTMLCanvasElement,
  paint?: PaintActor,
) {
  const { w, h, x, y, iw, ih } = viewport;
  if (paint && iw < w) {
    const zoom = Math.max(w / bg.naturalWidth, h / bg.naturalHeight) * 1.08;
    const bw = bg.naturalWidth * zoom,
      bh = bg.naturalHeight * zoom;
    ctx.save();
    ctx.fillStyle = "#23243b";
    ctx.fillRect(0, 0, w, h);
    ctx.filter = "blur(18px) brightness(0.55)";
    ctx.drawImage(bg, (w - bw) * 0.5, (h - bh) * 0.83, bw, bh);
    ctx.restore();
  }
  ctx.drawImage(bg, x, y, iw, ih);
  ctx.drawImage(layer, 0, 0, w, h);
  if (paint) {
    if (props.world.lightsOff) {
      ctx.save();
      ctx.filter = "brightness(0.46) saturate(0.76)";
      ctx.resetTransform();
      ctx.drawImage(ctx.canvas, 0, 0);
      ctx.restore();
    }
    if (!props.world.asleep) paint(ctx, layer.getBoundingClientRect());
  }
  if (
    props.foreground?.width &&
    props.world.place.objects?.length &&
    !props.world.asleep
  )
    ctx.drawImage(props.foreground, 0, 0, w, h);
}
function sample(kind: "sight" | "hearing") {
  if (kind === "hearing") return audio.sample();
  return compose()?.toDataURL("image/jpeg", 0.82) ?? null;
}
function fieldOfView() {
  const { w, h, x, y, iw, ih } = viewport;
  if (!w || !h || !iw || !ih || props.world.asleep) return;
  const rect = [-x / iw, -y / ih, (w - x) / iw, (h - y) / ih].map((n) =>
    Math.max(0, Math.min(1, n)),
  );
  const widths = (props.world.place.objects ?? []).flatMap((o) => {
    const img = items.get(sourceUrl(props.url, props.world.location, o));
    return img?.naturalWidth
      ? [
          {
            uid: o.uid,
            width: bounds(o, img, viewport).w / iw,
            height: o.height,
          },
        ]
      : [];
  });
  return { rect, widths, revision: props.world.place.revision };
}
defineExpose({ sample, fieldOfView, photo: compose });
function draw(time: number) {
  frame = requestAnimationFrame(draw);
  if (props.world.preparing) return;
  if (time - last < (props.world.route?.speed ? 15 : 32) || document.hidden)
    return;
  last = time;
  const c = canvas.value?.getContext("2d"),
    { w, h, iw, ih, x, y } = viewport;
  if (!c || !w) return;
  c.clearRect(0, 0, w, h);
  const { place, weather, fx } = props.world,
    t = time / 1000;
  if (place.road && photo.value?.complete)
    pavement(
      c,
      photo.value,
      viewport,
      place.road,
      routeAt(props.world.route, sceneNow(props.world.clock)).offset,
    );
  illuminate(c, w, h, place.indoor);
  drawDistance(c, separation, viewport, light.day);
  c.save();
  if (place.indoor) {
    c.beginPath();
    for (const [l, top, r, b] of place.windows)
      c.rect(x + l * iw, y + top * ih, (r - l) * iw, (b - top) * ih);
    c.clip();
    if (light.gold > 0) {
      c.fillStyle = "rgba(255,160,78," + light.gold * 0.23 + ")";
      c.fillRect(0, 0, w, h);
    }
  }
  const air = props.world.nature;
  if (weather !== "clear") {
    c.fillStyle =
      air?.sky === "thunder"
        ? "#102036b5"
        : air?.sky === "downpour"
          ? "#1c2b4396"
          : air?.sky === "overcast"
            ? "#44526470"
            : weather === "rain"
              ? "#18294452"
              : "#3435492e";
    c.fillRect(0, 0, w, h);
  }
  const reduced = reduceMotion.matches;
  paintNature(c, viewport, props.world, t, light.day, reduced);
  drawSky(c, viewport, props.world, t, light.day, reduced, audio.thunder);
  if (!reduced && (weather === "rain" || weather === "snow")) {
    const force = Math.max(1, air?.intensity ?? 1);
    const snow = weather === "snow",
      slope = (air?.drift ?? -1) * 0.14;
    c.strokeStyle = "#cbe6ff";
    c.fillStyle = "#fafcff";
    c.lineCap = "round";
    const n = Math.min(
      points.length,
      Math.ceil((w * h * (air?.intensity ?? 1)) / (snow ? 3600 : 1300)),
    );
    for (let i = 0; i < n; i++) {
      const m = points[i],
        speed =
          (snow ? 44 : 540 * Math.sqrt(force)) *
          m.v *
          (place.indoor ? 0.77 : 1);
      const py = mod(m.y * h + speed * t, h + 30) - 15;
      const px =
        mod(
          m.x * w + speed * t * slope + (snow ? Math.sin(t + m.a) * 22 : 0),
          w + 16,
        ) - 8;
      c.globalAlpha = m.r * (snow ? 0.72 : place.indoor ? 0.55 : 0.4);
      c.beginPath();
      if (snow) {
        c.arc(px, py, m.r * 2.1, 0, Math.PI * 2);
        c.fill();
      } else {
        const length = (place.indoor ? 12 : 20) * m.r * force;
        c.lineWidth = m.r * 1.25;
        c.moveTo(px, py);
        c.lineTo(px + length * slope, py + length);
        c.stroke();
      }
    }
  }
  c.restore();
  drawItems(c, "back", t);
  const front = props.foreground;
  if (front && place.objects?.length) {
    if (
      front.width !== canvas.value!.width ||
      front.height !== canvas.value!.height
    ) {
      front.width = canvas.value!.width;
      front.height = canvas.value!.height;
    }
    const ctx = front.getContext("2d");
    if (ctx) {
      ctx.setTransform(front.width / w, 0, 0, front.height / h, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawItems(ctx, "front", t);
    }
  }
  if (!reduced) {
    if (
      visibleAmbient(place.ambient?.kind, weather, place.indoor, light.day) !==
      "none"
    )
      particles(c, place.ambient, t);
    if (fx) particles(c, fx, t);
  }
  const bg = photo.value;
  if (
    props.recordFrame &&
    bg?.complete &&
    bg.naturalWidth &&
    bg.currentSrc === new URL(background.value, document.baseURI).href
  )
    props.recordFrame(w, h, (ctx) =>
      paintLayers(ctx, bg, c.canvas, props.paintActor),
    );
}
function sound() {
  audio.set(
    props.world.weather === "rain" &&
      (!props.world.place.indoor || props.world.place.windows.length > 0),
    props.world.place.indoor,
    props.quiet || document.hidden,
    props.world.nature?.intensity ?? 1,
    props.world.nature?.sky === "thunder",
  );
}
watch(
  () => props.world,
  () => {
    position();
    sound();
  },
);
watch(() => props.quiet, sound);
onMounted(() => {
  observer = new ResizeObserver(position);
  observer.observe(canvas.value!);
  position();
  sound();
  frame = requestAnimationFrame(draw);
  document.addEventListener("visibilitychange", sound);
  window.addEventListener("pointerdown", audio.unlock);
  window.addEventListener("keydown", audio.unlock);
});
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  observer.disconnect();
  audio.close();
  document.removeEventListener("visibilitychange", sound);
  window.removeEventListener("pointerdown", audio.unlock);
  window.removeEventListener("keydown", audio.unlock);
});
</script>
<template>
  <div class="scenery" aria-hidden="true">
    <img
      v-if="world.place.spatial && !world.asleep"
      :src="background"
      alt=""
      style="filter: blur(18px) brightness(0.55); transform: scale(1.08)"
    />
    <img
      :style="{ objectPosition: world.asleep ? '34% 47%' : '50% 83%' }"
      :src="background"
      alt=""
      ref="photo"
      @load="
        position();
        separate();
      "
    />
    <canvas ref="canvas"></canvas>
  </div>
</template>
<style scoped>
.scenery,
img,
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.scenery {
  z-index: -1;
  overflow: hidden;
  transition: filter 0.65s;
}
img {
  object-fit: cover;
  object-position: 50% 83%;
}
.scenery::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(
    #12112635,
    transparent 26%,
    transparent 70%,
    #0c0e2580
  );
}
</style>
