import type { Application, WebGLRenderer } from "pixi.js";
type Engine = typeof import("pixi.js");
let pending: Promise<Application<WebGLRenderer>> | undefined;
let users = 0;

async function create(pixi: Engine) {
  const app = new pixi.Application<WebGLRenderer>();
  await app.init({
    width: 640,
    height: 800,
    resolution: Math.min(2, window.devicePixelRatio || 1),
    backgroundAlpha: 0,
    autoStart: false,
    preference: "webgl",
    premultipliedAlpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  return app;
}

export async function residentRenderer(pixi: Engine) {
  users++;
  const task = (pending ??= create(pixi));
  let shared: Application<WebGLRenderer>;
  try {
    shared = await task;
  } catch (error) {
    users--;
    if (pending === task) pending = undefined;
    throw error;
  }
  const canvas = document.createElement("canvas");
  canvas.width = shared.canvas.width;
  canvas.height = shared.canvas.height;
  const ctx = canvas.getContext("2d")!;
  const stage = new pixi.Container();
  const ticker = new pixi.Ticker();
  ticker.add(
    () => {
      shared.renderer.render({ container: stage, clear: true });
      ctx.globalCompositeOperation = "copy";
      ctx.drawImage(shared.canvas, 0, 0);
    },
    undefined,
    pixi.UPDATE_PRIORITY.LOW,
  );
  let released = false;
  return {
    renderer: shared.renderer,
    stage,
    canvas,
    ticker,
    start: () => ticker.start(),
    stop: () => ticker.stop(),
    destroy() {
      if (released) return;
      released = true;
      ticker.stop();
      stage.destroy({ children: true });
      ticker.destroy();
      canvas.remove();
      if (--users === 0) {
        pending = undefined;
        shared.destroy(true, { children: true });
      }
    },
  };
}
