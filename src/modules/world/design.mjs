import { depthPlan } from "./depth.mjs";
import { recoverStep } from "../../skills/avatar/recovery.mjs";
import { defaultSceneObjects } from "./object-limits.mjs";
import { checkedImage, inspect } from "../../adapters/models/images.mjs";
export const weatherKinds = ["clear", "cloudy", "rain", "snow"];
export const effects = [
  "none",
  "fireflies",
  "petals",
  "leaves",
  "dust",
  "sparkles",
  "bubbles",
  "hearts",
];
export const idles = [
  "auto",
  "wander",
  "distant",
  "stretch",
  "sway",
  "rest",
  "still",
];
import { layers } from "./nature.mjs";
export const bedroom = {
  name: "卧室",
  skyline: { horizon: 0.875 },
  indoor: true,
  windows: [[0.48, 0.03, 0.905, 0.377]],
  layers: { sky: [[0.5, 0.04, 0.895, 0.32]], trees: [], water: [] },
  walk: [0.39, 0.61],
  floor: 0.95,
  height: 0.81,
  weather: ["clear", "cloudy", "rain", "snow"],
  ambient: { kind: "none" },
  description: "床边亮着一盏暖灯，窗外能看见城市天际线，床前有柔软的地毯。",
};
export const kitchen = {
  name: "厨房",
  indoor: true,
  windows: [[0.413, 0.18, 0.575, 0.41]],
  walk: [0.32, 0.68],
  floor: 0.9,
  height: 0.8,
  weather: ["clear", "cloudy", "rain", "snow"],
  ambient: { kind: "none" },
  description: "薄荷绿橱柜围着料理台，窗前是水槽，左边的灶台上放着红锅。",
};
export const bathroom = {
  name: "浴室",
  indoor: true,
  windows: [],
  walk: [0.34, 0.68],
  floor: 0.92,
  height: 0.8,
  weather: ["clear"],
  ambient: { kind: "none" },
  description: "浴缸靠左，右侧是洗手台和圆镜，脚下铺着柔软的防滑垫。",
};
export const home = {
  layers: {
    sky: [
      [0.42, 0.04, 0.542, 0.18],
      [0.563, 0.04, 0.667, 0.163],
    ],
    trees: [],
    water: [],
  },
  name: "家",
  skyline: { horizon: 0.42, balcony: true },
  ground: { edge: [0.714, 0.62, 0.62, 0.62, 0.69], vanish: 0.5 },
  indoor: true,
  windows: [
    [0.415, 0.03, 0.544, 0.557],
    [0.558, 0.03, 0.67, 0.557],
  ],
  walk: [0.32, 0.68],
  floor: 0.9,
  height: 0.82,
  weather: ["rain", "cloudy", "clear"],
  ambient: { kind: "dust", color: "#ffe2a4", density: 0.25, speed: 0.3 },
  description: "客厅里，窗前有一块空地毯。",
};
const clamp = (value, min, max, fallback) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
export function particle(input, indoor = false) {
  const kind = effects.includes(input?.kind) ? input.kind : "none";
  if (indoor && ["fireflies", "petals", "leaves"].includes(kind))
    return { kind: "none" };
  return {
    kind,
    color: /^#[0-9a-f]{6}$/i.test(input?.color) ? input.color : "#ffdb99",
    density: clamp(input?.density, 0.1, 1, 0.45),
    speed: clamp(input?.speed, 0.15, 2, 0.7),
  };
}
export function geometry(name, plan, view) {
  if (
    typeof view?.indoor !== "boolean" ||
    view.empty !== true ||
    !Number.isFinite(view.floor) ||
    view.floor < 0.62 ||
    view.floor > 1
  )
    throw Error("场景没有可用的站立区域");
  const indoor = view.indoor;
  const windows =
    indoor && Array.isArray(view.windows)
      ? view.windows
          .filter(
            (b) =>
              Array.isArray(b) &&
              b.length === 4 &&
              b.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
              b[2] > b[0] &&
              b[3] > b[1],
          )
          .slice(0, 8)
      : [];
  const walk =
    Array.isArray(view.walk) &&
    view.walk.length === 2 &&
    view.walk.every(Number.isFinite) &&
    view.walk[0] <= 0.5 &&
    view.walk[1] >= 0.5
      ? [Math.max(0.14, view.walk[0]), Math.min(0.86, view.walk[1])]
      : [0.5, 0.5];
  const weather = Array.isArray(plan.weather)
    ? [...new Set(plan.weather.filter((x) => weatherKinds.includes(x)))]
    : [];
  if (indoor && !windows.length) weather.splice(0, weather.length, "clear");
  return {
    name,
    indoor,
    windows,
    layers: layers(view, indoor, windows),
    road:
      !indoor &&
      Number.isFinite(view.road) &&
      view.road >= 0.48 &&
      view.road < view.floor
        ? view.road
        : undefined,
    walk,
    ground: view.ground,
    floor: clamp(view.floor, 0.68, 0.94, 0.86),
    height: clamp(view.height, 0.43, view.floor - 0.075, 0.72),
    weather: weather.length ? weather : ["clear"],
    ambient: particle(plan.ambient, indoor),
    description: String(plan.description ?? name).slice(0, 220),
  };
}
const style =
  "kind 可选 none/fireflies/petals/leaves/dust/sparkles/bubbles/hearts，color 为 #rrggbb，density 为0.1至1，speed 为0.15至2。";
export async function planEffect(models, world, description, signal) {
  const manager = models.management.client();
  if (!manager) throw Error("请配置管理模型");
  const data = await manager.submit(
    "plan_effect",
    [
      {
        role: "system",
        content:
          '你是场景美术，根据环境和请求编排短时粒子效果。通过工具提交 {"kind":"sparkles","color":"#ffdbaa","density":0.5,"speed":1,"seconds":6}。' +
          style +
          "保持克制，室内不生成飘落树叶、花瓣或萤火虫。",
      },
      {
        role: "user",
        content: JSON.stringify({
          scene: world.place.description,
          clock: world.clock,
          indoor: world.place.indoor,
          weather: world.weather,
          description,
        }),
      },
    ],
    signal,
  );

  return {
    ...particle(data, world.place.indoor),
    seconds: clamp(data.seconds, 2, 20, 6),
  };
}
import { composition, makeObjects } from "./composition.mjs";
export async function drawScene(
  models,
  name,
  description,
  stage = () => {},
  clock,
  environment = {},
  limit = defaultSceneObjects,
  growth,
  recovery,
) {
  const manager = models.management.client(),
    vision = models.vision.client(),
    draw = models.image.sceneClient();
  if (!manager || !vision || !draw)
    throw Error("需要管理、图像生成和视觉检查模型");
  stage("根据当地环境规划背景与独立物件");
  const plan = await recoverStep(
    async () =>
      manager.submit("plan_scene", [
        {
          role: "system",
          content:
            '规划一个原创日系动画陪伴场景。通过工具提交 {"description":"简短的地点和光线","prompt":"背景画师的具体构图指令","weather":["clear","cloudy","rain"],"ambient":{"kind":"none","color":"#ffddaa","density":0.4,"speed":0.7}}。天气按地点、季节和时间选合理候选，第一项为初始天气。仅可选 clear/cloudy/rain/snow。无窗室内选clear。相邻地点优先延续当前天气，远行或用户明确指定时结合目的地调整。' +
            style +
            "clock 是角色当地时间。environment 是相邻场景的地点、天气和季节参考，focus 是可选布景重点，用户明确指定目的地特征时优先；室外按当地季节选择植被和积雪，室内结合窗外、灯光与当地时间。先决定什么应存在，再决定分层。额外返回 fixed 字符串数组（地面、远景、墙体等不需要交互的固定物）和 objects 数组（仅限用户明确需要交互或对活动有实际用途的物件，不为凑数而拆分。普通照明、装饰吊灯、墙饰、固定桌椅和远处陈设默认放入 fixed 并直接绘入背景，仅有动态光效不是拆层理由。每项格式 {name,detail,interaction:switch或move,mount:ceiling或wall或floor,depth:front或back,motion:hang或sway或glow或still,box:[左,上,右,下]}。只为独立开关使用switch，能自由摆放的选move。吊灯永远是ceiling，壁灯是wall，落地灯才是floor，box为0到1相对坐标）。front 在人物前只能在两侧或脚下；back 在人后。独立物件按需设置，limit 是上限，无需凑满，没有则空，不能把关键地面和承重物拆出。动效天空、雨雪、水波由引擎提供。prompt 仅描述不含独立物件的完整背景，预留位置并画出后方被遮挡区域。室内的窗框与窗帘属于近景，玻璃区域完整无遮挡，单独用 outlook 描述窗外远景的地貌和地平线，不在近景画死时间和天气。室外近景是地面与路边物件，远景是天空与地平线。使用便于昼夜调光的中性散射光。描述中只写稳定的空间细节。不要把太阳、月亮、动态天气、飘落物画死在背景。户外步道、街道优先横向构图，画面下方为可无缝重复的完整路面，不画固定近景物体。中间地面留给站立角色，画面两侧安排环境细节，考虑手机竖向中心裁切。",
        },
        {
          role: "user",
          content: JSON.stringify({
            name,
            description,
            clock,
            environment,
            limit,
          }),
        },
      ]),
    stage,
  );
  if (!plan.prompt || typeof plan.prompt !== "string")
    throw Error("场景规划失败");
  const { fixed, objects } = composition(plan, limit);
  stage("绘制背景");
  const prompt =
    "原创精致日系二次元游戏场景背景，横版3:2，完整不透明，满幅无边，无文字、无人物、无动物、无人形剪影。视平线合理，中景中央有适合全身角色站立走动的连续地面，脚落在画面约86%高度。无雨丝、雪花、粒子特效。" +
    plan.prompt.slice(0, 1800) +
    "。fixed 中的所有固定陈设和装饰必须直接绘入背景，吊挂装饰与天花板有明确的完整连接。当前环境参考（以目标地点设计为准）" +
    JSON.stringify({
      period: clock?.period,
      season: environment.season,
      zone: clock?.zone,
      weather: plan.weather?.[0] ?? environment.weather,
      fixed,
    }) +
    "。下列独立物件在其他图层绘制，此处留空并补全后方背景：" +
    JSON.stringify(objects);
  let image = await recoverStep(() => draw(prompt), stage),
    place,
    redrawn = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    stage(attempt ? "重新检查地面和窗户" : "检查地面和窗户");
    try {
      const view = await inspect(
        vision,
        '分析空场景。通过工具提交 {"empty":true,"indoor":false,"floor":0.88,"height":0.70,"walk":[0.25,0.75],"windows":[]}。全部坐标是相对整张图左上角0到1小数。empty指中央有空地适合站人且没有其他人物。另给ground:{"edge":[0.7,0.62,0.62,0.62,0.7],"vanish":0.5}，edge 为画宽0%、25%、50%、75%、100%处地面与远墙或道路边界的y，vanish为透视消失点x。floor为中央人物脚底适合的y，height为该位置人物全身应占的画高比例，walk为同一脚底水平线能走动的连续范围，绕开家具和障碍，不能走就[0.5,0.5]。室内仅将透出室外天空景色的玻璃内侧无窗框矩形逐块登记为windows的[left,top,right,bottom]。另给sky为无树枝、无建筑、无窗框遮挡的最大天空矩形数组，室内必须完全在windows内。water为湖面或河面内部沿岸顺序的多边形顶点[[x,y],...]，trees为近处可摆动树梢的位置[[x,y],...]，没有的都给空数组。若室外有横贯左右、前方无障碍物可平移的横向步道，额外返回road为该路面远端边缘的y比例，否则null。',
        image,
        "locate_scene",
      );
      const floor = Number(view.floor);
      if (Number.isFinite(floor))
        view.floor = floor > 1 && floor <= 100 ? floor / 100 : floor;
      if (view.empty === false && !attempt) {
        redrawn = true;
        stage("调整构图，留出中央站立区");
        image = await draw(
          prompt +
            "。上一张中央站立区被占用。画面下方中央必须是空旷连续的地面，桌椅和固定陈设都放在左右两侧，无顾客、服务员或剪影。",
        );
        continue;
      }
      try {
        place = geometry(name, plan, view);
      } catch (error) {
        if (
          !growth?.repairProduction ||
          attempt ||
          view.empty !== true ||
          typeof view.indoor !== "boolean" ||
          !/^[0-9.%]+$/.test(String(view.floor))
        )
          throw error;
        place = await growth.repairProduction(
          "scene",
          { floor: view.floor },
          (v) => {
            const fraction = parseFloat(view.floor);
            if (
              !Number.isFinite(v.floor) ||
              ![1, 100, 1000].some(
                (d) => Math.abs(fraction / d - v.floor) < 0.0001,
              )
            )
              throw Error("未按实际比例转换");
            return geometry(name, plan, { ...view, floor: v.floor });
          },
          stage,
        );
      }
      break;
    } catch (e) {
      if (attempt || redrawn || [401, 403, 404, 429].includes(e.status))
        throw e;
    }
  }
  if (!place) throw Error("场景没有可用的站立区域");
  const { bytes, type } = checkedImage(image);
  place.fixed = fixed;
  place.depth = depthPlan(place);
  let distance;
  if (place.depth.kind === "windows") {
    stage("绘制独立窗外远景");
    try {
      const exterior = await draw(
        "横向日系动画背景。仅画窗外所见的远景，不画室内、窗户、玻璃反光、窗框、栏杆、人物和前景。保留远处城市或自然轮廓，上方约一半开阔天空。中性散射日光，没有固定太阳、月亮、星星、雨雪、灯光或文字。与下述环境一致：" +
          String(plan.outlook || plan.description || name).slice(0, 450),
      );
      distance = checkedImage(exterior);
      place.depth.separate = true;
    } catch (e) {
      console.warn("[scene-distance] 使用已标定的原图远景", e.status ?? e.name);
    }
  }
  place.createdIn = {
    zone: clock?.zone,
    local: clock?.local,
    period: clock?.period,
    season: environment.season,
    weather: place.weather[0],
  };
  const files = await makeObjects(
    models,
    image,
    place,
    redrawn ? objects.slice(0, Math.max(0, limit - 1)) : objects,
    stage,
    { ...recovery, growth },
  );
  return { place, bytes, type, files, distance };
}

export async function seasonalPlate(models, base, season) {
  const styles = {
    spring: "春天，新叶和零星春花",
    summer: "盛夏，浓密绿叶",
    autumn: "深秋，金黄和红褐色树叶",
    winter: "冬天，落叶树只剩光秃树枝，地面少许积雪",
  };
  if (!Object.hasOwn(styles, season)) throw Error("season");
  const draw = models.image.sceneClient(),
    vision = models.vision.client();
  if (!draw || !vision) throw Error("需要生图和视觉模型");
  const image = await draw(
    "保持原图构图、镜头、建筑、水岸线、树干位置和中心可走区域完全一致，仅改变物候为" +
      styles[season] +
      "。中性天光，天空不出现太阳或月亮。不要人、文字、飘落物、雨丝和雪花。",
    base,
  );
  const art = checkedImage(image);
  const result = await vision.submit("review_art", [
    {
      role: "user",
      content: [
        {
          type: "text",
          text:
            "比较原背景和季节变体。仅当地点相同、天空和水面位置一致、站立区域未改变、无人物、无日月且符合" +
            styles[season] +
            "时将 ok 设为 true，否则设为 false。",
        },
        ...[base, image].map((url) => ({
          type: "image_url",
          image_url: { url },
        })),
      ],
    },
  ]);
  if (result.ok !== true) throw Error("季节画面检视未通过");
  return art;
}
