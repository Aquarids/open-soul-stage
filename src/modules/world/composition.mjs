import {
  checkSuspension,
  measuredProp,
  mountOf,
  paint,
  sceneProp,
} from "./prop-geometry.mjs";
import { grounded, groundPlane } from "./ground.mjs";
import { useTools } from "../runtimes/service.mjs";
import { spawn } from "node:child_process";
import { checkedImage, inspect } from "../../adapters/models/images.mjs";
const clean = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
export function composition(plan, limit) {
  const fixed = Array.isArray(plan.fixed)
    ? plan.fixed
        .map((v) => clean(v, 50))
        .filter(Boolean)
        .slice(0, 999)
    : [];
  const objects = [];
  for (const item of Array.isArray(plan.objects) ? plan.objects : []) {
    const name = clean(item?.name, 40),
      box = item?.box;
    if (!name || fixed.includes(name) || objects.some((o) => o.name === name))
      continue;
    const depth = item.depth === "front" ? "front" : "back";
    const validBox =
      Array.isArray(box) &&
      box.length === 4 &&
      box.every((x) => Number.isFinite(x) && x >= 0 && x <= 1);
    const [l, t, r, b] = validBox ? box : [0, 0, 0, 0];
    if (
      objects.length >= limit ||
      !["switch", "move"].includes(item.interaction) ||
      !validBox ||
      r - l < 0.03 ||
      b - t < 0.03 ||
      (r - l) * (b - t) > 0.48 ||
      (depth === "front" && r > 0.36 && l < 0.64 && t < 0.74)
    ) {
      fixed.push(name);
      continue;
    }
    objects.push({
      name,
      box,
      depth,
      interaction: item.interaction,
      mount: mountOf(item),
      motion:
        item.interaction === "switch"
          ? "glow"
          : ["hang", "sway", "glow"].includes(item.motion)
            ? item.motion
            : "still",
      detail: clean(item.detail, 140),
    });
  }
  return {
    fixed,
    objects: objects.sort(
      (a, b) => Number(a.depth === "front") - Number(b.depth === "front"),
    ),
  };
}
export async function frame(bytes, encode = false) {
  const { ffmpeg } = await useTools("placement");
  const codec = bytes[0] === 255 ? "mjpeg" : bytes[0] === 82 ? "webp" : "png";
  const options = encode
    ? ["-f", "rawvideo", "-pixel_format", "rgba", "-video_size", "768x512"]
    : ["-f", "image2pipe", "-c:v", codec];
  const out = encode
    ? ["-c:v", "png", "-f", "image2pipe"]
    : ["-vf", "scale=768:512", "-pix_fmt", "rgba", "-f", "rawvideo"];
  return new Promise((resolve, reject) => {
    const p = spawn(
      ffmpeg,
      [
        "-loglevel",
        "error",
        ...options,
        "-i",
        "pipe:0",
        "-frames:v",
        "1",
        ...out,
        "pipe:1",
      ],
      { windowsHide: true, timeout: 12000, stdio: ["pipe", "pipe", "ignore"] },
    );
    const chunks = [];
    p.stdout.on("data", (c) => chunks.push(c));
    p.once("error", reject);
    p.stdin.on("error", reject);
    p.once("close", (code) => {
      const data = Buffer.concat(chunks);
      if (code || (!encode && data.length !== 768 * 512 * 4))
        reject(Error("图层解码失败"));
      else resolve(data);
    });
    p.stdin.end(bytes);
  });
}
export async function inspectProp(
  vision,
  base,
  rgba,
  place,
  object,
  stage = () => {},
  maxChecks = 2,
) {
  const plane = groundPlane(place);
  let item = measuredProp(object, rgba);
  for (let round = 0; round < maxChecks; round++) {
    const placed = grounded(
      [
        ...place.objects.map((o) =>
          o.src && o.uid ? o : sceneProp(o, place.indoor),
        ),
        sceneProp(item, place.indoor),
      ],
      plane,
    ).at(-1);
    const composed = Buffer.from(base);
    paint(composed, rgba, placed);
    const geometry =
      placed.support === "ceiling" ? checkSuspension(placed, rgba) : null;
    if (!vision && geometry)
      return {
        composed,
        object: {
          ...item,
          support: placed.support,
          contactY: placed.contactY,
          review: geometry,
        },
      };
    const preview =
      "data:image/png;base64," +
      (await frame(composed, true)).toString("base64");
    stage((round ? "复检摆放 · " : "检视摆放 · ") + object.name);
    const result = await inspect(
      vision,
      '检查实际渲染后的完整场景。仅检查指定独立物体。检查完整边缘、与背景的支撑关系和连接点。吊挂物的吊线顶端必须连到天花板或延伸出画面顶部，灯罩不能被裁断，不能出现在地板上；壁挂要贴墙，落地物要有支撑。开关功能不决定安装方式。若明显悬空、穿插、重复、缺件、硬切边、遮挡通道则拒绝。通过工具提交 {"ok":true,"reason":"观察依据","repair":"layout或redraw","mount":"ceiling或wall或floor","x":0.5,"y":0.8,"height":0.2}。坐标为相对左上角底部中心，仅失败时提供修正值。以下是资料：' +
        JSON.stringify({
          name: item.name,
          detail: item.detail,
          mount: placed.support,
          x: placed.x,
          y: placed.y,
          height: placed.height,
        }),
      preview,
      "review_item",
    );
    if (result.ok === true) {
      const { x, y, height, support, contactY } = placed;
      const width =
        (height * (item.src[2] - item.src[0])) / (item.src[3] - item.src[1]);
      return {
        composed,
        object: {
          ...item,
          x,
          y,
          height,
          support,
          contactY,
          box: [x - width / 2, y - height, x + width / 2, y],
          review: clean(result.reason, 180),
        },
      };
    }
    if (
      result.ok !== false ||
      result.repair !== "layout" ||
      round + 1 >= maxChecks
    )
      throw Object.assign(Error("独立物件检视未通过"), {
        feedback: clean(result.reason, 180),
        strategy: result.repair,
        current: {
          ...item,
          x: placed.x,
          y: placed.y,
          height: placed.height,
          mount: placed.support,
        },
      });
    const mount = ["ceiling", "floor", "wall"].includes(result.mount)
      ? result.mount
      : item.mount;
    if (mount !== item.mount) item = measuredProp({ ...object, mount }, rgba);
    const height = Math.min(
      (0.98 * (item.src[3] - item.src[1])) / (item.src[2] - item.src[0]),
      Number.isFinite(result.height)
        ? Math.max(0.03, Math.min(0.9, result.height))
        : item.height,
    );
    const half =
      (height * (item.src[2] - item.src[0])) / (item.src[3] - item.src[1]) / 2;
    item = {
      ...item,
      height,
      x: Math.min(
        1 - half,
        Math.max(half, Number.isFinite(result.x) ? result.x : item.x),
      ),
      y: Math.min(
        1,
        Math.max(height, Number.isFinite(result.y) ? result.y : item.y),
      ),
    };
  }
  throw Error("缺少检视");
}
export async function makeObjects(
  models,
  image,
  place,
  objects,
  stage,
  { owner, growth, repairs = 0 } = {},
) {
  const files = [];
  place.objects = [];
  place.omitted = [];
  if (!objects.length) return files;
  let base;
  const draw = models.image.layerClient?.(),
    vision = models.vision.client();
  for (const object of objects) {
    let feedback = "";
    for (let attempt = 0; ; attempt++) {
      stage((attempt ? "按反馈重画 · " : "绘制独立物件 · ") + object.name);
      try {
        if (!draw) throw Error("图层模型不可用");
        base ??= await frame(checkedImage(image).bytes);
        const data = await draw(
          "参考底图的画风、透视和光线，只画指定单个独立物件，其他区域全部为真正透明 PNG，无背景、文字、人物、光晕或棋盘格。横版3:2画布，保持物件完整，边缘留透明余量，吊挂物带完整吊线至上方。box是预期位置而非裁剪边界。" +
            JSON.stringify({ ...object, feedback }),
          image,
        );
        const file = checkedImage(data);
        if (file.type !== "image/png") throw Error("透明层格式不符");
        const rgba = await frame(file.bytes);
        let result;
        try {
          result = await inspectProp(
            vision,
            base,
            rgba,
            place,
            object,
            stage,
            repairs ? 2 : 1,
          );
        } catch (e) {
          if (
            e.strategy !== "layout" ||
            !owner ||
            !growth?.canEvolve?.() ||
            repairs < 2
          )
            throw e;
          stage("天理回放物件定位 · " + object.name);
          const { defaultPlacement, stagePlacement } =
            await import("../growth/engineer.mjs");
          const diagnosis = await growth.diagnose(owner, {
            place,
            object,
            background: await frame(base, true),
            layer: file.bytes,
            source: defaultPlacement,
            current: e.current,
            vision,
            attempts: Math.min(2, repairs - 1),
            signal: AbortSignal.timeout(240000),
          });
          const placed = diagnosis.unchanged
            ? e.current
            : stagePlacement(diagnosis.input, diagnosis.out);
          const composed = Buffer.from(base);
          paint(composed, rgba, placed);
          const width =
            (placed.height * (placed.src[2] - placed.src[0])) /
            (placed.src[3] - placed.src[1]);
          result = {
            composed,
            object: {
              ...object,
              ...placed,
              support: placed.mount,
              box: [
                placed.x - width / 2,
                placed.y - placed.height,
                placed.x + width / 2,
                placed.y,
              ],
              review: diagnosis.review?.reason ?? diagnosis.diagnosis.reason,
            },
          };
        }
        base = result.composed;
        place.objects.push({ ...result.object, index: files.length });
        files.push(file);
        break;
      } catch (e) {
        if (
          attempt < Math.min(2, repairs) &&
          (e.strategy === "redraw" ||
            /图层缺失|背景不透明|物件不完整|透明层格式/.test(e.message))
        ) {
          feedback = e.feedback || e.message;
          continue;
        }
        console.warn(
          "[scene-prop]",
          object.name,
          e.feedback ?? e.status ?? e.name,
        );
        place.omitted.push(object.name);
        break;
      }
    }
  }
  return files;
}
