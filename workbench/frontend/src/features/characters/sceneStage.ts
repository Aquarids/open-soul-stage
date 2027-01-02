import * as T from "three";
import { installSigns } from "./signs";
import { photoSize } from "./photo";
import type { VideoFrameSink } from "./videoRecording";
import { makeBed } from "./resting";
import { assemble, sightLine, type Model } from "./assembly";
import { sceneLight } from "./sceneLight";
import { sceneFixtures } from "./fixtures";
import { tabletop } from "./tabletop";
import { townCrowd, type Crowd } from "./crowd";
import { storyEffects } from "./storyEffects";
import type { Environment, WorldNotice } from "./environment";
import { cloudBank } from "./clouds";
import type { rainSound } from "./rain";
import { daylight } from "../../../../../src/modules/world/daylight.mjs";

export const followView = { distance: 7.6, theta: 0.12, pitch: 0.28 };
export function groundShadow() {
  const shadow = new T.Mesh(
    new T.CircleGeometry(0.38, 24),
    new T.MeshBasicMaterial({
      color: 0x292436,
      transparent: true,
      opacity: 0.23,
      depthWrite: false,
    }),
  );
  shadow.userData.shadow = true;
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  return shadow;
}
export function sceneStage(
  el: HTMLElement,
  model: Model | null,
  signal: AbortSignal,
  audio: ReturnType<typeof rainSound>,
) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(39, 1, 0.04, 1000);
  const gl = new T.WebGLRenderer({ antialias: true, alpha: true });
  gl.setPixelRatio(Math.min(2, devicePixelRatio));
  const indoor = !!model?.indoor;
  const windowVisible = !indoor || !!model?.positions?.window;
  const clouds = cloudBank();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const skyLayer = document.createElement("canvas");
  skyLayer.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  const layer = skyLayer.getContext("2d")!;
  const skyView = {
    indoor,
    windows: [],
    layers: { sky: [[0, 0, 1, 0.62]], water: [], trees: [] },
  };
  gl.domElement.style.position = "relative";
  el.append(skyLayer, gl.domElement);
  let raining = false,
    muted = true,
    storm = false,
    volume = 1;
  const sound = () =>
    audio.set(raining, indoor, muted || document.hidden, volume, storm);
  const unlock = () => {
    if (raining && !muted) audio.unlock();
  };
  window.addEventListener("pointerdown", unlock, { signal });
  window.addEventListener("keydown", unlock, { signal });
  document.addEventListener("visibilitychange", sound, { signal });
  signal.addEventListener(
    "abort",
    () => {
      audio.close();
      skyLayer.remove();
    },
    { once: true },
  );
  const resize = new ResizeObserver(() => {
    if (!el.clientHeight || !el.clientWidth) return;
    camera.aspect = el.clientWidth / el.clientHeight;
    camera.updateProjectionMatrix();
    gl.setSize(el.clientWidth, el.clientHeight);
    skyLayer.width = Math.min(960, el.clientWidth);
    skyLayer.height = Math.round(skyLayer.width / camera.aspect);
  });
  resize.observe(el);
  const geo = new Map<string, T.BufferGeometry>(),
    mats = new Map<string, T.Material>(),
    rig: Record<string, T.Group> = {};
  const hemi = new T.HemisphereLight(0xfff6ec, 0x9893c1, 1.95),
    sun = new T.DirectionalLight(0xffe3c0, 2.05);
  sun.position.set(4, 9, 4);
  scene.add(hemi, sun);
  if (model) {
    assemble(model, false, scene, new T.Group(), rig, geo, mats);
    installSigns(model, scene, rig, signal);
  }
  const lamps = new Map<string, T.PointLight>();
  for (const o of model?.objects ?? [])
    if (o.actions.includes("toggle") && o.position) {
      const bulb = new T.PointLight(0xffbb6d, 4.7, 4.8);
      bulb.position.fromArray(o.position);
      lamps.set(o.uid, bulb);
      scene.add(bulb);
    }
  function illuminate(uid: string, group: string, on: boolean | undefined) {
    const lamp = lamps.get(uid);
    if (!lamp) return;
    lamp.intensity = on ? 5 : 0;
    for (const item of rig["room:" + group]?.children ?? [])
      if (
        item instanceof T.Mesh &&
        item.material instanceof T.MeshBasicMaterial
      )
        item.visible = !!on;
  }
  const points = new Float32Array(1000 * 3);
  for (let i = 0; i < points.length; i++) points[i] = Math.random() * 16 - 8;
  const weather = new T.Points(
    new T.BufferGeometry().setAttribute(
      "position",
      new T.BufferAttribute(points, 3),
    ),
    new T.PointsMaterial({
      size: 0.04,
      color: 0xe1f4ff,
      transparent: true,
      opacity: 0.65,
    }),
  );
  scene.add(weather);
  weather.frustumCulled = false;
  const fog = new T.FogExp2(0xc7d4df, 0);
  let cloudAt = -Infinity,
    flashAt = -Infinity,
    day = 1,
    minute = "";
  const lightning = new T.HemisphereLight(0xe2eeff, 0x91a6cd, 0);
  scene.add(lightning);
  const extras = townCrowd(scene, model, geo, mats, signal);
  const narrative = storyEffects(scene, model);
  function atmosphere(
    world: Environment,
    anchor: T.Vector3,
    dt: number,
    ms: number,
    dim: boolean,
    quiet: boolean,
    events?: WorldNotice[],
    crowd?: Crowd,
  ) {
    extras(crowd, ms);
    if (!reduced) narrative(events, ms);
    const air = world.nature;
    const sky = air?.sky ?? world.weather;
    const time = ms / 1000;
    const fx = world.fx && (world.fx.until ?? Infinity) > ms ? world.fx : null;
    const fire = fx?.kind === "fireflies";
    const wet = world.weather === "rain" && windowVisible;
    const intensity = air?.intensity ?? 1;
    if (
      raining !== wet ||
      muted !== quiet ||
      storm !== (sky === "thunder") ||
      volume !== intensity
    ) {
      raining = wet;
      muted = quiet;
      volume = intensity;
      storm = sky === "thunder";
      sound();
      if (navigator.userActivation?.hasBeenActive) unlock();
    }
    const tick = world.clock.zone + Math.floor(ms / 60000);
    if (tick !== minute) {
      day = daylight(new Date(ms), world.clock.zone).day;
      minute = tick;
    }
    lighting({ now: ms, zone: world.clock.zone }, sky, dim, air);
    if (time - cloudAt >= 0.075) {
      cloudAt = time;
      const { width: w, height: h } = skyLayer;
      layer.clearRect(0, 0, w, h);
      if (windowVisible)
        clouds(
          layer,
          { x: 0, y: 0, w, h, iw: w, ih: h },
          { nature: air, place: skyView },
          time,
          day,
          reduced,
          () => {
            audio.thunder();
            flashAt = time;
          },
        );
    }
    lightning.intensity = storm
      ? Math.max(0, 1.6 * Math.exp(-7 * (time - flashAt)))
      : 0;
    fog.color.set(day > 0.45 ? 0xc7d4df : 0x566583);
    fog.density = windowVisible
      ? (air?.mist ?? 0) *
        (indoor
          ? 0.022
          : Math.min(
              0.08,
              0.72 / Math.max(1, camera.position.distanceTo(anchor)),
            ))
      : 0;
    scene.fog = fog.density > 0 ? fog : null;
    const rain = fx?.kind === "rain" || wet;
    weather.visible =
      !reduced &&
      (fire ||
        rain ||
        fx?.kind === "snow" ||
        (windowVisible && world.weather === "snow"));
    if (!weather.visible) return;
    weather.material.color.set(fire ? 0xffdd82 : 0xe1f4ff);
    weather.material.size = fire
      ? 0.049
      : rain
        ? 0.023 * Math.min(1.6, intensity)
        : 0.059;
    weather.geometry.setDrawRange(
      0,
      Math.round(Math.min(1000, fire ? 160 : 530 * intensity)),
    );
    if (model?.indoor && !fire) {
      weather.position.set(0, 1, -4.3);
      weather.scale.z = 0.13;
    } else {
      weather.position.copy(anchor);
      weather.scale.z = 1;
    }
    for (let i = 1; i < points.length; i += 3) {
      if (fire) points[i] = 0.45 + Math.sin(time + i) * 0.7;
      else {
        points[i] -= dt * (rain ? 8 : 1.1);
        points[i - 1] += dt * (air?.drift ?? 0) * (rain ? 1.3 : 0.66);
        if (points[i - 1] > 8) points[i - 1] -= 16;
        if (points[i - 1] < -8) points[i - 1] += 16;
        if (points[i] < -4) points[i] += 12;
      }
    }
    weather.geometry.attributes.position.needsUpdate = true;
  }
  function dress(model: Model, body: T.Group, bones: Record<string, T.Group>) {
    return assemble(model, true, scene, body, bones, geo, mats);
  }
  function resident(
    model: Model,
    body: T.Group,
    bones: Record<string, T.Group>,
  ) {
    const split = model.bodyCount ?? model.parts.length;
    dress({ ...model, parts: model.parts.slice(0, split) }, body, bones);
    return dress({ ...model, parts: model.parts.slice(split) }, body, bones);
  }
  let skyTop = "",
    skyHorizon = "";
  const lighting = sceneLight(
    model,
    rig,
    (top, horizon) => {
      skyTop = top;
      skyHorizon = horizon;
      el.style.background = `linear-gradient(${top},${horizon} 58%,#647897)`;
    },
    sun,
    hemi,
  );
  function paintSky(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, skyTop);
    gradient.addColorStop(0.58, skyHorizon);
    gradient.addColorStop(1, "#647897");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(skyLayer, 0, 0, width, height);
  }
  function renderOutput(output?: HTMLCanvasElement, frame?: VideoFrameSink) {
    if (!output || !skyTop) {
      gl.render(scene, camera);
      if (frame && skyTop) {
        const canvas = gl.domElement;
        frame(canvas.width, canvas.height, (ctx) => {
          paintSky(ctx, canvas.width, canvas.height);
          ctx.drawImage(canvas, 0, 0);
        });
      }
      return;
    }
    scene.traverseVisible((o) => {
      if (o.userData.ui) o.visible = false;
    });
    if (
      gl.domElement.width !== output.width ||
      gl.domElement.height !== output.height
    )
      gl.setDrawingBufferSize(output.width, output.height, 1);
    gl.render(scene, camera);
    const ctx = output.getContext("2d")!;
    paintSky(ctx, output.width, output.height);
    ctx.drawImage(gl.domElement, 0, 0, output.width, output.height);
    return ctx;
  }
  function photo() {
    const canvas = gl.domElement;
    if (
      signal.aborted ||
      !skyTop ||
      !canvas.width ||
      !canvas.height ||
      gl.getContext().isContextLost()
    )
      return null;
    const output = document.createElement("canvas");
    const size = gl.getSize(new T.Vector2()),
      ratio = gl.getPixelRatio();
    Object.assign(output, photoSize(size.x, size.y));
    const ctx = output.getContext("2d")!;
    paintSky(ctx, output.width, output.height);
    const hidden: T.Object3D[] = [];
    scene.traverseVisible((o) => {
      if (o.userData.ui) hidden.push(o);
    });
    try {
      for (const o of hidden) o.visible = false;
      gl.setDrawingBufferSize(output.width, output.height, 1);
      gl.render(scene, camera);
      ctx.drawImage(canvas, 0, 0);
    } finally {
      for (const o of hidden) o.visible = true;
      gl.setDrawingBufferSize(size.x, size.y, ratio);
      gl.render(scene, camera);
    }
    return output;
  }
  const clearView = sightLine(model, rig);
  function orbit(
    anchor: T.Vector3,
    distance: number,
    theta: number,
    pitch: number,
  ) {
    const a = model?.indoor ? T.MathUtils.clamp(theta, -0.58, 0.58) : theta;
    camera.position
      .set(
        Math.sin(a) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(a) * Math.cos(pitch),
      )
      .multiplyScalar(distance)
      .add(anchor);
    camera.lookAt(anchor);
    if (distance < 22 && pitch < 0.57) clearView(camera, anchor);
    else
      for (const [key, g] of Object.entries(rig))
        if (!key.includes("sky.")) g.visible = true;
  }
  return {
    photo,
    renderOutput,
    bed: makeBed(scene, model),
    updateFixtures: sceneFixtures(
      model,
      rig,
      tabletop(scene, geo, mats),
      illuminate,
    ),
    scene,
    camera,
    gl,
    resize,
    geo,
    mats,
    rig,
    atmosphere,
    resident,
    dress,
    orbit,
  };
}
