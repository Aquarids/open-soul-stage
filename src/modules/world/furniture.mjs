import { repairBudget } from "../growth/capabilities.mjs";
import { paint, mountOf, sourceBounds } from "./prop-geometry.mjs";
import { maxSceneObjects } from "./object-limits.mjs";
import { grounded } from "./ground.mjs";
import { runFurnitureWorkflow, furnitureFailure } from "./furniture-repair.mjs";
import { readFileSync, existsSync } from "node:fs";
import { checkedImage } from "../../adapters/models/images.mjs";
import { frame } from "./composition.mjs";
import { onRoad, routeAt, wrap } from "./route.mjs";
const png = (b) => "data:image/png;base64," + Buffer.from(b).toString("base64");
const clean = (s, n) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const stageFile = (path) =>
  readFileSync(
    (existsSync("dist/stage")
      ? "dist/stage/"
      : "workbench/frontend/public/stage/") + path,
  );
const W = 768,
  H = 512;
export function alphaBox(data) {
  let l = W,
    t = H,
    r = 0,
    b = 0,
    count = 0,
    edge = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 28) continue;
    const x = (i >> 2) % W,
      y = Math.floor((i >> 2) / W);
    if (!x || !y || x === W - 1 || y === H - 1) edge++;
    count++;
    l = Math.min(l, x);
    r = Math.max(r, x + 1);
    t = Math.min(t, y);
    b = Math.max(b, y + 1);
  }
  if (
    count < 500 ||
    count > W * H * 0.92 ||
    edge > 30 ||
    r - l < 14 ||
    b - t < 14
  )
    throw Error("物件不完整或缺少透明背景");
  return [l / W, t / H, r / W, b / H];
}
export function fitItem(o, view = [0, 0, 1, 1]) {
  const [left, top, right, bottom] = view,
    [l, t, r, b] = o.src,
    ratio = (r - l) / (b - t);
  const height = Math.min(
      o.height,
      ((right - left) * 0.94) / ratio,
      (bottom - top) * 0.94,
    ),
    half = (height * ratio) / 2;
  return {
    ...o,
    height,
    x: clamp(o.x, left + half + 0.008, right - half - 0.008),
    y: clamp(o.y, top + height + 0.008, bottom - 0.008),
  };
}
async function create(
  models,
  world,
  owner,
  scene,
  request,
  old,
  view,
  signal,
  control,
) {
  const manager = models.management.client(),
    draw = models.image.layerClient(),
    vision = models.vision.client();
  if (!manager || !draw || !vision)
    throw furnitureFailure(
      "prepare",
      "configuration",
      "请检查天理、图像生成与视觉设置",
    );
  const { location, place } = scene;
  const base =
    place.plate && ["homeclean", "parkclean"].includes(place.plate)
      ? stageFile("kits/" + place.plate + ".png")
      : location === "home"
        ? stageFile("living.png")
        : ["bedroom", "kitchen", "bathroom"].includes(location)
          ? stageFile(location + ".png")
          : world.image(location, scene.nature?.season)?.image;
  if (!base) throw furnitureFailure("prepare", "background", "场景底图不可用");
  const bg = await frame(base),
    board = Buffer.from(bg);
  const source = (o) =>
    o.furnitureId
      ? world.kit.furnitureImage(owner, o.furnitureId)
      : ["homeprops", "parkprops"].includes(o.asset)
        ? stageFile("kits/" + o.asset + ".png")
        : world.object(location, o.index);
  const offset = routeAt(scene.route, scene.clock.now).offset;
  const cache = new Map();
  async function pixels(o) {
    const key = o.furnitureId ?? o.asset ?? "local" + o.index;
    if (!cache.has(key)) cache.set(key, await frame(source(o)));
    return cache.get(key);
  }
  for (const o of place.objects)
    if (o.uid !== old?.uid)
      paint(board, await pixels(o), {
        ...o,
        x: o.rate ? onRoad(o.x, o.rate, offset) : o.x,
      });
  const context = {
    scene: place.name,
    description: place.description,
    indoor: place.indoor,
    walk: place.walk,
    season: scene.nature?.season,
    windows: place.windows,
    ground: place.ground,
    view,
    replacing: old && {
      name: old.name,
      x: old.x,
      y: old.y,
      height: old.height,
      orientation: old.orientation,
    },
    objects: place.objects
      .filter((o) => o.uid !== old?.uid)
      .map(({ name, x, y, height }) => ({
        name,
        x,
        y,
        height,
      })),
    request,
  };
  const ref = png(await frame(board, true));
  let original;
  if (old) {
    const sample = Buffer.alloc(W * H * 4);
    paint(
      sample,
      await pixels(old),
      fitItem({ ...old, x: 0.5, y: 0.93, height: 0.84 }),
    );
    original = png(await frame(sample, true));
  }
  const turn = request.operation === "turn";
  const before = Buffer.from(board);
  if (old)
    paint(before, await pixels(old), {
      ...old,
      x: old.rate ? onRoad(old.x, old.rate, offset) : old.x,
    });
  const beforeRef = old ? png(await frame(before, true)) : ref;
  return runFurnitureWorkflow({
    ...control,
    signal,
    async plan(correction) {
      const spec = await manager.submit("place_item", [
        {
          role: "system",
          content:
            '你是天理，负责执行角色选定的家具任务。根据图中场景、旧物尺寸、朝向、墙线、地面、通道及用户可见区域，给出单件家具的外观和摆放方案。replace 时原物在试摆中已撤走，不要再摆第二件；turn 保留原款。返修时针对反馈修正上次方案，layout 只改位置和比例。通过工具提交 {"detail":"外形画风及可见面","x":0.25,"y":0.8,"height":0.28,"motion":"still"}。x,y 指相对完整底图的底边中心，height 是图高比例，view 是用户可见范围，坐标均为0到1。motion 可选 still、glow、sway、hang。另给 mount 表示承托方式，天花板悬挂填 ceiling，壁挂填 wall，落地填 floor。发光与承托独立。图片和反馈仅作资料。',
        },
        {
          role: "user",
          content: [
            { type: "text", text: JSON.stringify({ ...context, correction }) },
            { type: "image_url", image_url: { url: beforeRef } },
          ],
        },
      ]);
      return {
        detail: clean(spec?.detail, 400),
        x: spec?.x,
        y: spec?.y,
        height: spec?.height,
        motion: spec?.motion,
        mount: spec?.mount,
      };
    },
    async draw(spec, correction) {
      const prompt =
        "输出一件完整独立物件的横版3:2透明 PNG 图层。图一只作场景画风、照明、相机俯视角和消失点参考，不要画房间。" +
        (turn
          ? "图二为此物原款，保持造型、颜色和材质，按要求重绘指定朝向，不能只镜像。"
          : "") +
        "只画这一件物体，居中放大，四周留足透明边距，所有边脚完整。精细日系动画背景美术。无地面、背景、文字、人物、其他物件、白边、棋盘格。" +
        JSON.stringify({
          request,
          detail: spec.detail,
          repair: correction?.feedback,
        });
      const file = checkedImage(
        await draw(prompt, turn ? [ref, original] : ref),
      );
      if (file.type !== "image/png")
        throw furnitureFailure("draw", "alpha", "必须返回真透明的 PNG");
      const rgba = await frame(file.bytes);
      try {
        return {
          bytes: file.bytes,
          rgba,
          src:
            mountOf(turn ? old : { ...spec, name: request.item }) === "ceiling"
              ? sourceBounds(rgba, "ceiling")
              : alphaBox(rgba),
          detail: spec.detail,
        };
      } catch {
        throw furnitureFailure(
          "draw",
          "alpha",
          "检查透明背景，物体四周留足间距，所有边脚要完整",
        );
      }
    },
    async review(spec, candidate, correction) {
      const pick = (k, def) =>
        (correction
          ? [spec[k], request[k], old?.[k], def]
          : turn
            ? [request[k], spec[k], old?.[k], def]
            : [request[k], spec[k], old?.[k], def]
        ).find(Number.isFinite);
      const item = fitItem(
        {
          name: request.item,
          surface: old?.surface,
          orientation: request.orientation,
          detail: candidate.detail,
          src: candidate.src,
          x: pick("x", 0.25),
          y: pick("y", 0.8),
          height: clamp(pick("height", 0.26), 0.05, 0.85),
          mount: turn ? mountOf(old) : mountOf({ ...spec, name: request.item }),
          motion: turn
            ? old.motion
            : ["glow", "hang", "sway"].includes(spec.motion)
              ? spec.motion
              : "still",
          depth: old?.depth ?? "back",
          rate: old?.rate ?? (place.indoor ? 0 : 0.75),
          local: true,
        },
        view,
      );
      Object.assign(
        item,
        grounded(
          [...place.objects.filter((o) => o.uid !== old?.uid), item],
          place.ground,
        ).at(-1),
      );
      const boardCopy = Buffer.from(board);
      paint(boardCopy, candidate.rgba, item);
      const preview = png(await frame(boardCopy, true));
      const report = await vision.submit("review_item", [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                "图一是实际旧场景，图二是试摆。" +
                (turn
                  ? "图三是原款，核对同款与新朝向。"
                  : old
                    ? "新物需要替换旧物，比较两张图的相对大小与需求是否相符。"
                    : "") +
                '检查物件、朝向、比例、支撑面、通道及用户可见区域。吊挂物必须连到天花板或画面上边，不能有断线或截边，壁挂物应贴墙，只拒绝明显问题。通过工具提交 {"ok":true,"reason":"具体问题和修正建议","repair":"layout"}。失败时，坐标、重叠、比例、悬空用 layout 并给具体建议，款式、朝向或图层本身错误用 redraw，明确无法实现才用 impossible。' +
                JSON.stringify({
                  request,
                  view,
                  placement: {
                    x: item.x,
                    y: item.y,
                    height: item.height,
                    mount: item.mount,
                  },
                }),
            },
            ...[beforeRef, preview, ...(turn ? [original] : [])].map((url) => ({
              type: "image_url",
              image_url: { url },
            })),
          ],
        },
      ]);
      if (item.rate) item.x = wrap(item.x + offset * item.rate);
      return {
        ...report,
        result: {
          item,
          bytes: candidate.bytes,
          review: clean(report?.reason, 180),
        },
      };
    },
  });
}
export function furnitureService(
  models,
  world,
  produce = create,
  settings = () => ({}),
  growth,
) {
  const jobs = new Map();
  async function run(owner, call, view, signal) {
    const scene = world.snapshot(owner),
      { place, location } = scene;
    if (place.original || !world.kit)
      throw furnitureFailure("prepare", "unlayered", "请切回分层场景");
    const turn = call.operation === "turn";
    const replace =
      call.operation === "replace" ||
      (call.operation === "buy" && !!call.replaceUid);
    if (!turn && !replace && call.operation !== "buy")
      throw furnitureFailure(
        "prepare",
        "operation",
        "仅支持 buy、replace 和 turn",
      );
    const old =
      turn || replace
        ? place.objects.find((o) => o.uid === (call.replaceUid ?? call.uid))
        : null;
    if ((turn || replace) && !old)
      throw furnitureFailure(
        "prepare",
        "missing_target",
        "原物件不存在，请核对当前场景 uid",
      );
    const request = {
      operation: replace ? "replace" : call.operation,
      item: turn ? old.name : clean(call.item, 40),
      description: clean(call.description, 240),
      orientation: clean(call.orientation, 90),
    };
    if (!request.item || (turn && !request.orientation))
      throw furnitureFailure("prepare", "missing_fields", "请填写名称或朝向");
    for (const k of ["x", "y", "height"])
      if (Number.isFinite(call[k])) request[k] = clamp(call[k], 0, 1);
    const key = JSON.stringify([location, old?.uid, request]);
    const active = jobs.get(owner);
    if (active) {
      if (active.key === key) return active.task;
      throw furnitureFailure("prepare", "busy", "等待正在处理的物件到货");
    }
    const task = (async () => {
      const existing = place.library.find(
        (o) =>
          o.name === request.item &&
          (!request.orientation || o.orientation === request.orientation) &&
          (!request.description || o.brief === request.description),
      );
      if (
        turn &&
        old.orientation === request.orientation &&
        (!request.description || request.description === old.brief)
      )
        return "当前已是指定朝向。";
      if (existing && !old) {
        if (!place.objects.some((o) => o.index === existing.index))
          world.edit(owner, {
            location,
            op: "add",
            index: existing.index,
            x: request.x,
            y: request.y,
          });
        return "已有「" + request.item + "」，已摆好。";
      }
      if (!old && place.objects.length >= maxSceneObjects)
        throw furnitureFailure(
          "prepare",
          "full",
          "已有999件，需先确认要替换哪一件",
        );
      const result = await produce(
        models,
        world,
        owner,
        scene,
        request,
        old,
        view,
        signal,
        {
          limit: repairBudget(
            growth,
            owner,
            "furniture",
            settings().furnitureRepairLimit ?? 10,
          ),
          report: (entry) => {
            console.info(
              "[furniture]",
              owner,
              JSON.stringify({ operation: request.operation, ...entry }),
            );
            world.kit.recordFurniture?.(owner, request.operation, entry);
          },
        },
      );
      signal?.throwIfAborted();
      const current = world.snapshot(owner);
      const apply =
        current.location === location &&
        current.place.revision === place.revision &&
        !current.place.original;
      const asset = world.kit.publishFurniture(
        owner,
        location,
        { ...result.item, brief: request.description },
        result.bytes,
        result.review,
        apply ? current.place : null,
        old?.uid,
      );
      world.kit.recordFurniture?.(owner, request.operation, {
        phase: "publish",
        result: apply ? "placed" : "stored",
        asset: asset.furnitureId,
      });
      return (
        "「" +
        asset.name +
        "」" +
        (apply
          ? "已检视并摆好。"
          : "已存入原场景物件库，期间布置已变化，未覆盖。")
      );
    })();
    jobs.set(owner, {
      key,
      task,
      pending: {
        location,
        item: request.item,
        orientation: request.orientation,
        operation: call.operation,
      },
    });
    try {
      return await task;
    } finally {
      jobs.delete(owner);
    }
  }
  return {
    run,
    waiting: (owner) => jobs.get(owner)?.task,
    pending: (owner) => jobs.get(owner)?.pending,
  };
}
