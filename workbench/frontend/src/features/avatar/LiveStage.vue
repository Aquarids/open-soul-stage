<script setup lang="ts">
import { lifeClip } from "../characters/dailyMotion";
import type { LivingTask } from "../characters/community";
import { bindSideShoulder } from "../../../../../src/modules/avatar/motion/side-binding.mjs";

import {
  stabilize,
  stabilizeFocus,
  correctionFactor,
  type Calibration,
} from "../../../../../src/modules/avatar/motion/calibration.mjs";
import {
  settle,
  type Affect,
} from "../../../../../src/modules/behavior/affect.mjs";
import { reflexPose } from "../../../../../src/modules/avatar/motion/reflex.mjs";
import type { Reflex } from "../../../../../src/modules/behavior/affect.mjs";
import {
  customPose,
  type CustomClip,
} from "../../../../../src/modules/avatar/motion/custom.mjs";
import {
  leisure,
  type IdleRoom,
} from "../../../../../src/modules/avatar/motion/leisure.mjs";
import type { WebGLRenderer } from "pixi.js";
import {
  bindStageViewport,
  frameClock,
  headTracking,
} from "../../../../../src/modules/avatar/motion/frame.mjs";
import { alignAtlas } from "../../../../../src/modules/avatar/motion/seams.mjs";
import { prepareCubismTextures } from "./cubismTextures";
import {
  cleanTurnAlpha,
  cheekSample,
  matchSkin,
  matchDirection,
} from "../../../../../src/modules/avatar/motion/complexion.mjs";
import {
  viewScale,
  modelSpace,
} from "../../../../../src/modules/avatar/motion/model-space.mjs";
import {
  fitTurnSheet,
  garmentHem,
  shoeFloor,
} from "../../../../../src/modules/avatar/motion/turn-fit.mjs";
import { rearFit } from "../../../../../src/modules/avatar/motion/rear-fit.mjs";
import { bindPerformer } from "../../../../../src/modules/avatar/motion/performer.mjs";
import { onMounted, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import {
  followPose,
  sharedFollow,
} from "../../../../../src/modules/avatar/motion/follow.mjs";
import type { Cubism4InternalModel } from "@jannchie/pixi-live2d-display/cubism4";
import {
  sampleAction,
  stroll,
  actions,
} from "../../../../../src/modules/avatar/motion/actions.mjs";
import { dancePose } from "../../../../../src/modules/avatar/motion/dance.mjs";

import { drawGuides } from "../../../../../src/modules/avatar/motion/skeleton.mjs";
import { cuffPart } from "../../../../../src/modules/avatar/motion/gestures.mjs";
import { roomFrame, sceneNow, type World } from "../characters/environment";
import { routeAt } from "../../../../../src/modules/world/route.mjs";
import DanceStage from "./DanceStage.vue";
import ActionStage from "./ActionStage.vue";

import type { Rig } from "../../../../../src/modules/avatar/motion/dance.mjs";

import {
  createDynamics,
  liveDriver,
  motionDriver,
  type Dynamics,
} from "../../../../../src/modules/avatar/motion/dynamics.mjs";
const wind = ref(
  typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
    ? -1
    : 1,
);
const dynamics = shallowRef<Dynamics>();
watch(wind, (value) => {
  if (dynamics.value) dynamics.value.controls.wind = Math.max(0, value);
});
const bound = shallowRef<Rig>(),
  active = ref(""),
  take = ref(0);

const dancing = ref(false),
  hasRig = ref(false);
const props = defineProps<{
  url: string;
  resident?: boolean;
  dailyTask?: LivingTask;
  spatialHeading?: {
    direction: "front" | "back" | "left" | "right";
    walking: boolean;
    elapsed: number;
  };
  world?: World;
  worldUrl?: string;
  room?: IdleRoom;
  sceneWind?: number;
  waiting?: boolean;
  asleep?: boolean;
  fit?: Calibration;
  checks?: boolean;
  lip?: number;
  speaking?: boolean;
  affect?: Affect;
  reaction?: Reflex;
  release?: number;
}>();
watch(
  () => props.sceneWind,
  (amount) => {
    if (amount !== undefined && wind.value >= 0) wind.value = amount;
  },
  { immediate: true },
);
const emit = defineEmits<{
  surface: [value: HTMLCanvasElement | undefined];
  status: [content: string];
  loaded: [url: string, ok: boolean];
  drift: [offset: number, y: number, scale: number, mode?: string];
}>();
const idleMotion = leisure();
const stretch: CustomClip = {
  kind: "action",
  duration: 3.8,
  frames: [
    { t: 0 },
    {
      t: 0.34,
      head: -7,
      lean: -3,
      upperL: 21,
      upperR: 46,
      foreL: 28,
      foreR: 103,
      smile: 0.45,
    },
    {
      t: 0.65,
      head: 5,
      lean: 3,
      upperL: 33,
      upperR: 40,
      foreL: 72,
      foreR: 85,
      smile: 0.52,
    },
    { t: 1 },
  ],
};
const overlay = ref<HTMLCanvasElement>();
const clipControl = ref<{ tick(ms: number): void }>(),
  danceControl = ref<{ tick(ms: number): void }>();
let frameTime = 0;
let reflexAt = -10000,
  releaseAt = -Infinity;
watch(
  () => props.reaction?.id,
  () => {
    reflexAt = frameTime;
    releaseAt = -Infinity;
  },
  { immediate: true },
);
watch(
  () => props.release,
  (target) => {
    if (target === props.reaction?.id) releaseAt = frameTime;
  },
);
let leisurePlaying = false;
const leisureWaiters = new Set<() => void>();
function finishLeisure() {
  leisurePlaying = false;
  for (const resolve of leisureWaiters) resolve();
  leisureWaiters.clear();
}
function settled() {
  if (!leisurePlaying) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      leisureWaiters.delete(finish);
      resolve();
    };
    const timer = window.setTimeout(finish, 6500);
    leisureWaiters.add(finish);
  });
}
let finished: (() => void) | undefined;
function endClip() {
  finished?.();
  finished = undefined;
}
let custom: CustomClip | undefined;
let queuedClip: CustomClip | undefined;
let chain = Promise.resolve();
function present(name: string, clip?: CustomClip) {
  if (name === "idle") return Promise.resolve();
  chain = chain.then(async () => {
    await settled();
    if (disposed) return;
    return playQueued(name, clip);
  });
  return chain;
}
function playQueued(name: string, clip?: CustomClip) {
  perform(name, clip);
  if (error.value || (ready.value && !bound.value)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    finished = resolve;
  });
}
let destination = "auto";
let elapsed = 0;
let queuedAction = "";
function setTime(t: number) {
  elapsed = t;
}
function perform(name: string, clip?: CustomClip) {
  custom = clip;
  if (name === "idle") endClip();
  if (!ready.value) {
    queuedAction = name;
    queuedClip = clip;
    return;
  }
  guides.value = false;
  pose.value = "自动";
  elapsed = 0;
  if (!bound.value) {
    if (name !== "idle") {
      const equivalent: Record<string, string> = {
        cute: "Cute",
        smile: "Smile",
        wink: "Wink",
      };
      const motion = motions.value.find(
        (m) => m.toLowerCase() === (equivalent[name] ?? name).toLowerCase(),
      );
      if (motion) play(motion);
    }
    return;
  }
  if (!clip && name.startsWith("walk:")) {
    destination = name.slice(5);
    name = "walk";
  } else destination = "auto";
  dancing.value = !clip && name === "dance";
  active.value = !clip && actions.some((a) => a.id === name) ? name : "";
  take.value++;
}
let photoFrame: (() => HTMLCanvasElement) | undefined;

const pose = ref("自动");
const guides = ref(false);
function toggleGuides() {
  guides.value = !guides.value;
  if (guides.value && !active.value) {
    active.value = "cute";
    take.value++;
  }
}
const host = ref<HTMLElement>();
const error = ref(""),
  ready = ref(false),
  motions = ref<string[]>([]);
defineExpose({ perform, present, settled, ready, photo: () => photoFrame?.() });
let disposed = false;
let dispose = () => {};
let play: (name: string) => void = () => {};
import { residentRenderer } from "./residentRenderer";
import { runtime } from "./cubismRuntime";
onMounted(async () => {
  try {
    const metadata = await (await fetch(props.url)).json();
    if (disposed) return;
    hasRig.value = metadata.SoulStage?.version === 1;
    const rig = hasRig.value
      ? await (
          await fetch(
            new URL("dance.json", new URL(props.url, location.origin)),
          )
        ).json()
      : null;
    if (disposed) return;
    if (rig?.a) {
      bound.value = rig;
      dynamics.value = createDynamics(rig, { wind: Math.max(0, wind.value) });
    }
    await runtime();
    const pixi = await import("pixi.js");
    const { Application, UPDATE_PRIORITY } = pixi;
    const { Live2DModel } =
      await import("@jannchie/pixi-live2d-display/cubism4");
    if (disposed) return;
    const app = props.resident
      ? await residentRenderer(pixi)
      : await (async () => {
          const app = new Application<WebGLRenderer>();
          await app.init({
            width: 640,
            height: 800,
            backgroundAlpha: 0,
            preserveDrawingBuffer: !!props.spatialHeading,
            preference: "webgl",
            backgroundColor: 0,
            autoStart: false,
            resolution: Math.min(2, window.devicePixelRatio || 1),
            antialias: false,
            premultipliedAlpha: true,
          });
          return app;
        })();
    dispose = () => app.destroy(true, { children: true });
    if (disposed) return dispose();
    const model = await Live2DModel.from(
      new URL(props.url, location.origin).href,
      {
        autoUpdate: false,
        autoFocus: false,
        autoHitTest: true,
      },
    );
    if (disposed) {
      model.destroy();
      return;
    }
    const assets: Record<string, unknown> = {};
    try {
      let tone: number[] | undefined;
      const extras: (HTMLCanvasElement | HTMLImageElement)[] = [];
      if (
        rig?.wardrobe ||
        rig?.sprite?.hairBack ||
        rig?.sprite?.paw ||
        rig?.sprite?.point ||
        rig?.lips
      ) {
        const atlas = new Image();
        atlas.src = new URL(
          "dance.png",
          new URL(props.url, location.origin),
        ).href;
        await atlas.decode();
        if (disposed) {
          model.destroy();
          return;
        }
        assets.atlas = model.textures.length;
        const aligned = document.createElement("canvas");
        aligned.width = atlas.naturalWidth;
        aligned.height = atlas.naturalHeight;
        const surface = aligned.getContext("2d", { willReadFrequently: true })!;
        surface.drawImage(atlas, 0, 0);
        if (rig.sprite?.head && rig.a?.eyeL && rig.a?.neck)
          tone = cheekSample(
            surface.getImageData(0, 0, aligned.width, aligned.height),
            rig,
          );
        assets.adjusted = rig.wardrobe?.parts ?? alignAtlas(surface, rig);
        extras.push(aligned);
        const ctx = document.createElement("canvas").getContext("2d")!;
        for (const side of ["L", "R"]) {
          if (!rig.sprite.paw && !rig.sprite.point) break;
          const { canvas, x, y, baseX, baseY } = cuffPart(ctx, rig, atlas, {
            side,
          });
          assets[side] = {
            x,
            y,
            baseX,
            baseY,
            width: canvas.width,
            height: canvas.height,
            texture: model.textures.length + extras.length,
          };
          extras.push(canvas);
        }
      }
      let backImage: HTMLImageElement | undefined;
      const world = props.world;
      if (world?.profile && world.sheets?.length === 3 && props.worldUrl) {
        const sheets = [
          ...world.sheets,
          world.profile,
          ...(world.rear ? [world.rear] : []),
        ];
        try {
          const images = await Promise.all(
            sheets.map(async (s) => {
              const img = new Image();
              img.src = props.worldUrl + "/plate/" + s.id;
              await img.decode();
              return img;
            }),
          );
          if (disposed) {
            model.destroy();
            return;
          }
          backImage = images[4];
          assets.profile = images.map((img, i) => ({
            texture: model.textures.length + extras.length + i,
            frames: sheets[i].frames,
            aspect: img.naturalWidth / img.naturalHeight,
          }));
          extras.push(
            ...images.map((img, i) => {
              if (i === 0) return img;
              const c = document.createElement("canvas");
              c.width = img.naturalWidth;
              c.height = img.naturalHeight;
              const g = c.getContext("2d")!;
              g.drawImage(img, 0, 0);
              const pixels = g.getImageData(0, 0, c.width, c.height);
              if (i < 3) cleanTurnAlpha(pixels.data);
              else matchDirection(pixels, tone, sheets[i].frames[1]);
              if (
                (i === 3 || (i < 3 && sheets[i].frames.length === 9)) &&
                Array.isArray(assets.profile)
              )
                assets.profile[i].fits = fitTurnSheet(
                  pixels,
                  sheets[i].frames,
                  rig,
                  i,
                );
              if (i >= 3 && Array.isArray(assets.profile))
                assets.profile[i].sole = shoeFloor(pixels, sheets[i].frames[2]);
              if (i === 3) bindSideShoulder(pixels, sheets[i].frames);
              g.putImageData(pixels, 0, 0);
              return c;
            }),
          );
        } catch (error) {
          emit("status", "转身素材加载失败，已保留正面模型。");
          console.warn("侧身素材加载失败，保留正面模型", error);
        }
      }
      if (world?.whole && props.worldUrl && rig?.wardrobe) {
        try {
          const image = new Image();
          image.src = props.worldUrl + "/plate/" + world.whole;
          await image.decode();
          if (disposed) {
            model.destroy();
            return;
          }
          const surface = document.createElement("canvas");
          surface.width = image.naturalWidth;
          surface.height = image.naturalHeight;
          const context = surface.getContext("2d")!;
          context.drawImage(image, 0, 0);
          const look = context.getImageData(
            0,
            0,
            surface.width,
            surface.height,
          );
          const index = model.textures.length + extras.length;
          if (backImage && world.rear && Array.isArray(assets.profile)) {
            const c = document.createElement("canvas");
            c.width = backImage.naturalWidth;
            c.height = backImage.naturalHeight;
            const g = c.getContext("2d")!;
            g.drawImage(backImage, 0, 0);
            assets.profile[4].legFit = rearFit(
              look,
              g.getImageData(0, 0, c.width, c.height),
              world.rear.frames,
              rig,
            );
          }
          if (Array.isArray(assets.profile))
            for (const s of assets.profile.slice(3))
              s.hem = garmentHem(look, rig);
          matchSkin(look, tone);
          context.putImageData(look, 0, 0);
          assets.performer = bindPerformer(rig, look, index);
          extras.push(surface);
        } catch {
          emit("status", "整套动作素材未能载入，已保留原有穿搭。");
        }
      }
      const release = prepareCubismTextures(model, pixi, extras);
      const destroy = dispose;
      dispose = () => {
        release();
        destroy();
      };
    } catch (error) {
      model.destroy();
      throw error;
    }
    if (model.internalModel) {
      const unbind = bindStageViewport(model.internalModel);
      const destroy = dispose;
      dispose = () => {
        unbind();
        destroy();
      };
    }
    model.anchor.set(0.5, 0.5);
    model.position.set(320, 400);
    const fit = rig?.a
      ? viewScale
      : Math.min(628 / model.width, 790 / model.height);
    model.scale.set(fit);
    if (props.checks)
      model.internalModel?.on("beforeModelUpdate", () => {
        if (pose.value === "自动") return;
        const open = pose.value === "闭眼" ? 0 : 1;
        model.setParameterValues({
          ParamEyeLOpen: open,
          ParamEyeROpen: open,
          ParamEyeBallX: 0,
          ParamEyeBallY: 0,
          ParamMouthOpenY: pose.value === "张嘴" ? 1 : 0,
          ParamAngleX: pose.value === "转头" ? 25 : 0,
          ParamAngleY: 0,
          ParamAngleZ: 0,
          ParamBodyAngleX: 0,
          ParamBodyAngleY: 0,
          ParamBodyAngleZ: 0,
        });
      });
    if (rig?.a && model.internalModel) {
      const internal = model.internalModel as Cubism4InternalModel;
      const trackHead = headTracking();
      const field = sharedFollow(
        internal.coreModel,
        rig.a,
        internal.originalWidth,
        internal.originalHeight,
        internal.pixelsPerUnit,
        rig,
        internal.renderer,
      );

      let timeline = createDynamics(rig),
        lastClip = "";

      const update = () => {
        const next = followPose((key) => model.getParameterValue(key));
        let leftOpen = model.getParameterValue("ParamEyeLOpen") ?? 1;
        let rightOpen = model.getParameterValue("ParamEyeROpen") ?? 1;
        trackHead(next, frameTime, pose.value === "自动");
        const affect = settle(props.affect);
        const moving = pose.value === "自动" && wind.value >= 0;
        const reaction = reflexPose(
          moving &&
            !props.asleep &&
            !active.value &&
            !custom &&
            !dancing.value &&
            !leisurePlaying
            ? props.reaction
            : undefined,
          (frameTime - reflexAt) / 1000,
          (frameTime - releaseAt) / 1000,
        );
        if (moving) {
          next.scowl = reaction.scowl || affect.irritation * 0.34;
          next.frown = Math.max(reaction.frown, affect.irritation * 0.22);
          next.pitch += reaction.pitch - affect.sadness * 0.14;
          next.yaw += reaction.yaw;
          next.roll +=
            reaction.roll + affect.warmth * 0.11 - affect.tension * 0.09;
          next.parameters.ParamEyeBallX = Math.max(
            -1,
            Math.min(1, next.parameters.ParamEyeBallX + reaction.gaze),
          );
          next.parameters.ParamMouthForm = Math.max(
            reaction.smile,
            affect.warmth * 0.95 - affect.sadness * 0.35,
          );
        }
        if (pose.value === "自动") {
          const seconds = frameTime / 1000;
          next.breath =
            (0.5 - 0.5 * Math.cos((seconds * 2 * Math.PI) / 4.3)) *
            (1 + 0.35 * affect.energy - 0.22 * affect.sadness);
          const blink = Math.min(
            ...[2.3, 6.9, 7.22, 12.4].map((at) =>
              Math.abs((seconds % 16) - at),
            ),
          );
          const openness = Math.min(1, Math.max(0, (blink - 0.018) / 0.09));
          leftOpen = rightOpen = openness;
        }
        const scene = props.world;
        const projected = roomFrame(scene, props.room);
        const heading = props.spatialHeading ?? projected;
        const idle = idleMotion(
          frameTime / 1000,
          heading
            ? {
                location: "shared",
                idle:
                  scene?.idle === "wander" ? "sway" : (scene?.idle ?? "auto"),
                height: 1,
                range: [0, 0],
                windowDirection: 0,
              }
            : props.room,
          (heading
            ? !heading.walking && !props.speaking && !props.asleep
            : !!props.waiting) &&
            moving &&
            !custom &&
            !active.value &&
            !dancing.value,
          affect,
          !heading && active.value === "walk"
            ? { serial: take.value, target: destination, elapsed }
            : undefined,
        );
        if (
          idle?.mode &&
          idle.elapsed !== undefined &&
          idle.mode !== "crossing"
        )
          leisurePlaying = true;
        else if (leisurePlaying) finishLeisure();
        const foot = projected ?? (!props.spatialHeading ? idle : null);
        if (foot)
          emit("drift", foot.x, foot.y ?? 0, foot.scale ?? 1, foot.mode);
        assets.stance = scene?.stance;
        if (assets.profile && scene) {
          const crossing = idle?.mode === "crossing" || idle?.mode === "wander";
          assets.orientation =
            scene.asleep || scene.stage?.away || scene.actorPlace
              ? null
              : {
                  now: performance.now() / 1000,
                  facing: heading?.direction ?? scene.facing,
                  destination: heading
                    ? heading.walking && heading.direction === "back"
                      ? "far"
                      : undefined
                    : idle?.destination,
                  path: heading
                    ? {
                        offset: 0,
                        walking: heading.walking,
                        elapsed: heading.elapsed,
                      }
                    : routeAt(scene.route, sceneNow(scene.clock)),
                  elapsed: heading
                    ? heading.walking && heading.direction === "back"
                      ? 0.89 + heading.elapsed
                      : 0
                    : crossing
                      ? idle.elapsed
                      : 0,
                  distance: crossing ? idle.distance : 0,
                  reduced: wind.value < 0,
                };
        }
        const amount = idle?.weight ?? 0,
          side = idle?.sign ?? 1;
        if (idle?.mode === "distant") {
          next.yaw += 0.58 * side * amount;
          next.pitch += 0.26 * amount;
          next.parameters.ParamEyeBallX =
            next.parameters.ParamEyeBallX * (1 - amount) + side * 0.68 * amount;
          next.parameters.ParamEyeBallY = 0.28 * amount;
        } else if (idle?.mode === "rest") {
          next.pitch -= amount * 0.46;
          next.roll += amount * 0.42 * side;
          leftOpen *= 1 - amount ** 2;
          rightOpen *= 1 - amount ** 2;
        } else if (idle?.mode === "sway") {
          next.roll += amount * Math.sin((idle.elapsed ?? 0) * 2.4) * 0.68;
          next.parameters.ParamMouthForm = Math.max(
            next.parameters.ParamMouthForm ?? 0,
            amount * 0.6,
          );
        }
        const id = custom ? "custom" : dancing.value ? "dance" : active.value;
        const at = (t: number) =>
          custom
            ? customPose(rig, custom, t)
            : id === "dance"
              ? dancePose(rig.a, t)
              : sampleAction(rig, id, t);
        const task = props.dailyTask ?? scene?.shared?.life?.activity;
        const acting =
          task?.started && !heading?.walking && !id && !props.asleep && moving;
        const body = acting
          ? customPose(rig, lifeClip(task.kind, frameTime / 1000), 0.5)
          : heading?.walking && !assets.profile
            ? sampleAction(rig, "walk", heading.elapsed)
            : id === "walk" && idle?.mode === "crossing"
              ? ["near", "center"].includes(destination)
                ? sampleAction(rig, "walk", elapsed)
                : stroll(rig, elapsed, idle.distance ?? 0)
              : id
                ? at(elapsed)
                : idle?.mode === "wander"
                  ? stroll(rig, idle.elapsed ?? 0, idle.distance ?? 0)
                  : idle?.mode === "stretch"
                    ? customPose(rig, stretch, idle.elapsed ?? 0)
                    : undefined;
        if (
          body &&
          (idle?.mode === "crossing" || (!id && idle?.mode === "wander"))
        ) {
          const gaze = body.gazeTurn ?? 0;
          body.headAngle += gaze * 0.018;
          next.parameters.ParamAngleX = next.parameters.ParamBodyAngleX = 0;
          next.parameters.ParamEyeBallX = gaze * 0.65;
        }
        stabilize(rig, body, props.fit);
        stabilizeFocus(next, props.fit);
        if (body && props.reaction && id !== "hush" && id !== "cute") {
          body.headAngle += reaction.roll * 0.045 + reaction.yaw * 0.05;
          if (body.expression)
            body.expression.smile = Math.max(
              body.expression.smile,
              reaction.smile,
            );
        }
        const key = id + ":" + wind.value;
        if (key !== lastClip) {
          timeline = createDynamics(rig, { wind: Math.max(0, wind.value) });
          lastClip = key;
        }
        let sim = wind.value >= 0 ? dynamics.value : undefined;
        if (sim) {
          if (id && (guides.value || dancing.value))
            sim = timeline.sample(elapsed, at);
          else
            sim.advance(
              frameTime / 1000,
              body ? motionDriver(body) : liveDriver(rig, next),
            );
        }
        if (body) {
          const smile = body.expression?.smile ?? 0,
            wink = body.expression?.wink ?? 0;
          leftOpen *= 1 - wink;
          next.parameters.ParamMouthForm = smile;
          next.parameters.ParamMouthOpenY = rig.lips ? 0 : smile * 0.19;
          next.parameters.ParamEyeLSmile = next.parameters.ParamEyeRSmile =
            smile;
        }
        if (custom && body && "eyeOpenness" in body) {
          const generated = body as ReturnType<typeof customPose>;
          leftOpen *= generated.eyeOpenness.R;
          rightOpen *= generated.eyeOpenness.L;
          next.parameters.ParamEyeBallX = 0;
          next.parameters.ParamEyeBallY = 0;
          next.parameters.ParamBrowLY = next.parameters.ParamBrowRY =
            generated.brow;
          next.parameters.ParamMouthOpenY = generated.open;
        }
        if (props.asleep && !body) {
          next.yaw = 0;
          leftOpen = rightOpen = 0;
          next.roll = 0.32;
          next.pitch = -0.4;
          next.parameters.ParamEyeBallX = next.parameters.ParamEyeBallY = 0;
        }
        next.parameters.ParamEyeLOpen = Math.max(
          0,
          Math.min(1, leftOpen, reaction.left),
        );
        next.parameters.ParamEyeROpen = Math.max(
          0,
          Math.min(1, rightOpen, reaction.right),
        );
        next.eyeOpen = Math.min(
          next.parameters.ParamEyeLOpen,
          next.parameters.ParamEyeROpen,
        );
        if (rig.lips && !body)
          next.parameters.ParamMouthOpenY =
            pose.value === "张嘴" ? 1 : reaction.open;
        if (props.speaking) next.parameters.ParamMouthOpenY = props.lip ?? 0;
        next.armWeight = correctionFactor(props.fit?.arms, 0.7, 0.46);
        field.update(
          next,
          sim,
          body,
          assets,
          moving && !props.asleep ? frameTime : undefined,
          affect,
        );
        if (guides.value && body && overlay.value) {
          const c = overlay.value.getContext("2d")!;
          c.resetTransform();
          c.clearRect(0, 0, 640, 800);
          c.translate(model.x, model.y);
          c.scale(model.scale.x, model.scale.y);
          c.translate(-512, -768);
          drawGuides(c, body);
        }
        model.setParameterValues(next.parameters);
      };
      internal.on("beforeModelUpdate", update);
      const destroy = dispose;
      dispose = () => {
        internal.off("beforeModelUpdate", update);
        field.dispose();
        destroy();
      };
    }
    if (!rig?.a)
      model.internalModel?.on("beforeModelUpdate", () => {
        if (props.speaking)
          model.setParameterValues({ ParamMouthOpenY: props.lip ?? 0 });
      });
    const step = frameClock(app.renderer.gl, (delta, time) => {
      frameTime = time;
      if (custom) {
        elapsed += delta / 1000;
        if (elapsed >= custom.duration) {
          custom = undefined;
          endClip();
        }
      } else if (dancing.value) danceControl.value?.tick(delta);
      else if (active.value) clipControl.value?.tick(delta);
      const size =
        fit *
        (dancing.value
          ? 0.85
          : active.value === "jump"
            ? 1 - 0.115 * Math.sin((Math.PI * elapsed) / 1.65) ** 2
            : 1);
      model.scale.set(size);
      model.position.set(
        320,
        400 +
          (fit - size) *
            (rig?.a ? modelSpace.sole - modelSpace.height / 2 : 768),
      );
      model.update(delta);
    });
    app.ticker.add(step, undefined, UPDATE_PRIORITY.HIGH);
    const stopPause = watch(
      () => props.world?.preparing,
      (paused) => {
        if (paused) app.stop();
        else app.start();
      },
    );
    const destroyStage = dispose;
    dispose = () => {
      stopPause();
      app.stop();
      app.ticker.remove(step);
      destroyStage();
    };
    app.stage.addChild(model);
    photoFrame = () => {
      if ("render" in app) {
        app.renderer.gl.clearColor(0, 0, 0, 0);
        app.render();
      }
      return app.canvas as HTMLCanvasElement;
    };
    host.value!.appendChild(app.canvas);
    if (props.spatialHeading)
      app.ticker.addOnce(
        () => {
          if (!disposed) emit("surface", app.canvas as HTMLCanvasElement);
        },
        undefined,
        UPDATE_PRIORITY.LOW - 1,
      );
    const groups = model.internalModel?.motionManager.definitions ?? {};
    motions.value = Object.keys(groups)
      .filter((k) => k && k.toLowerCase() !== "idle")
      .slice(0, 6);
    play = (name) => {
      pose.value = "自动";
      void model.motion(name, 0, 3);
    };
    ready.value = true;
    if (!props.world?.preparing) app.start();
    emit("loaded", props.url, true);
    if (queuedAction) {
      perform(queuedAction, queuedClip);
      queuedClip = undefined;
      queuedAction = "";
      if (!bound.value) endClip();
    }
  } catch (e) {
    if (disposed) return;
    endClip();
    emit("loaded", props.url, false);
    emit("status", "角色模型暂时无法播放，请检查模型版本和引用文件。");
    console.warn("Live2D preview", e);
    error.value =
      e instanceof Error && e.message.startsWith("Cubism")
        ? e.message
        : "模型无法播放，请检查模型版本和引用文件。";
  }
});
onBeforeUnmount(() => {
  disposed = true;
  photoFrame = undefined;
  if (props.spatialHeading) emit("surface", undefined);
  finishLeisure();
  endClip();
  dispose();
});
const names: Record<string, string> = {
  Blink: "眨眼",
  Talk: "说话",
  Nod: "点头",
  Shake: "摇头",
  TapBody: "轻触",
};
</script>
<template>
  <div class="live" :class="{ stage: dancing && checks }">
    <div v-if="checks && hasRig" class="motions">
      <button
        :aria-pressed="!dancing"
        @click="
          guides = false;
          dancing = false;
          active = '';
        "
      >
        日常</button
      ><button
        :aria-pressed="dancing"
        @click="
          guides = false;
          dancing = true;
          active = '';
        "
      >
        跳舞
      </button>
      <button
        v-if="checks && bound && !dancing"
        :aria-pressed="guides"
        @click="toggleGuides"
      >
        骨架与五官
      </button>
    </div>
    <div class="wind" v-if="checks && bound">
      <button
        v-for="option in [
          { n: -1, t: '原动作' },
          { n: 0, t: '无风' },
          { n: 1, t: '微风' },
          { n: 1.75, t: '和风' },
        ]"
        :key="option.n"
        :aria-pressed="wind === option.n"
        @click="wind = option.n"
      >
        {{ option.t }}
      </button>
    </div>
    <div class="viewer" ref="host">
      <small v-if="!ready && !worldUrl">{{
        error || "正在加载 Live2D…"
      }}</small>
      <canvas
        v-if="guides"
        ref="overlay"
        class="guides"
        width="640"
        height="800"
        aria-label="骨架辅助线"
      ></canvas>
    </div>
    <DanceStage
      ref="danceControl"
      v-if="dancing && ready"
      :key="take"
      :controls="!!checks"
      @time="setTime"
      @done="!checks && perform('idle')"
    />
    <ActionStage
      ref="clipControl"
      v-if="active && bound && !dancing && ready"
      :key="take"
      :action="active"
      :guides="guides"
      @time="setTime"
      @done="
        active = '';
        endClip();
      "
    />
    <div
      v-if="checks && bound && !dancing"
      class="motions clips"
      aria-label="表情与动作"
    >
      <button
        v-for="clip in actions"
        :key="clip.id"
        :aria-pressed="active === clip.id"
        @click="
          pose = '自动';
          active = clip.id;
          take++;
        "
      >
        {{ clip.label }}
      </button>
    </div>
    <div class="motions" v-if="checks && motions.length && !dancing && !bound">
      <button type="button" v-for="m in motions" :key="m" @click="play(m)">
        {{ names[m] || m }}
      </button>
    </div>
    <div class="motions" v-if="checks && ready && !dancing && !guides">
      <button
        type="button"
        v-for="name in ['自动', '正面', '闭眼', '张嘴', '转头']"
        :key="name"
        :aria-pressed="pose === name"
        @click="
          active = '';
          pose = name;
        "
      >
        {{ name }}
      </button>
    </div>
    <details
      v-if="
        checks && bound?.wristJoins?.L?.checked && bound.wristJoins.R?.checked
      "
      class="join-report"
    >
      <summary>腕部接缝检查</summary>
      <p>生成时单独检查两侧手腕与袖口的重叠区域，覆盖六个动作和跳舞。</p>
      <div v-for="(join, side) in bound.wristJoins" :key="side">
        画面{{ side === "L" ? "左" : "右" }}侧 · {{ join.checked }} 帧 ·
        {{ join.failed }} 帧透底 · 重叠 {{ join.overlap }} px
      </div>
    </details>
  </div>
</template>
<style scoped>
.wind {
  display: flex;
  justify-content: center;
  gap: 3px;
  padding: 3px;
  background: #111226a6;
  border: 1px solid var(--line);
  width: fit-content;
  max-width: 100%;
  border-radius: 14px;
  margin: 0 auto 8px;
  flex-wrap: wrap;
}
.wind button {
  background: none;
  border: none;
  color: var(--muted);
  font-size: 13px;
  padding: 6px 12px;
  border-radius: 11px;
}
.wind button[aria-pressed="true"] {
  color: var(--accent);
  background: #ffca951c;
}
.join-report {
  border-top: 1px solid var(--line);
  padding: 12px 18px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.8;
}
.join-report summary {
  color: var(--accent);
  cursor: pointer;
}
.join-report p {
  margin: 8px 0;
}

.live {
  width: 100%;
}
.stage .viewer {
  background: url(/stage/moonlight.webp) center/cover;
}
.guides {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  height: 100% !important;
}
.viewer {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 220px;
}
.viewer :deep(canvas) {
  width: 100%;
  height: auto;
  display: block;
  max-height: 60svh;
  object-fit: contain;
}
.motions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
  padding: 10px;
}
.motions.clips button {
  font-size: 14px;
  padding: 8px 13px;
}
.motions button[aria-pressed="true"] {
  color: var(--accent);
  border-color: var(--accent);
  background: #ffce9d13;
}
.motions button {
  font-size: 12px;
  padding: 5px 10px;
}
</style>
