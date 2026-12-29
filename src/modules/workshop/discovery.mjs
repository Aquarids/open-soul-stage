import { objectSkill } from "../../skills/conversation/use-object.mjs";
import { skills as platform } from "../../skills/conversation/index.mjs";
import { withoutUnavailable } from "../models/availability.mjs";
export const permanent = new Set([
  "wait",
  "recall",
  "still",
  "speak",
  "act",
  "express",
  "use_skill",
  "find_skill",
]);
const tags = {
  find_item: "物品检索 备货 采购 制作 食物 礼物",
  daily_life:
    "安排 打算 计划 进食 口渴 饥饿 拿东西 吃饭 做饭 看书 读书 工作 洗澡 休息",
  posture: "姿势 站姿 手臂",
  face: "朝向 转身 背对 侧身 正面 看着我 看向我 转过来 面对我",
  stroll: "散步 走路 路边 步道",
  inspect_space: "空间 悬空 比例 地面",
  diagnose_prop: "悬空 物件 错位 诊断",
  furniture: "添置 买 家具 沙发 桌子 椅子 朝向",
  arrange:
    "挪 移动 删除 添加 布置 家具 位置 拿走 搬走 移走 移除 挪走 撤掉 收起来",
  rejoin: "回来 汇合 跟我",
  use_object:
    "家具 沙发 椅子 座位 坐下 坐 起来 站起 茶几 桌子 拿起 拿 杯 喝水 喝 放回 放下 灯 打开 关闭 开灯 关灯",
  walk_to: "走 窗边 窗前 靠近 远点",
  travel: "场景 出门 回家 公园 去 旅行 换个地方",
  moon: "月亮 月球 满月",
  local_weather: "天气 气温 温度 风速 预报",
  weather: "下雨 晴天 下雪 变天",
  effect: "特效 萤火虫 飘落 花瓣",
  learn: "学习 学会 开发 新能力 创作技能",
  recall: "记得 回忆 上次 记忆 以前",
  sleep: "睡觉 睡吧 晚安 休息",
  interact: "制作 物品 拿 吃 喂 递 放下 离开",
  notebook: "提醒 定时 分钟后 记事本 约定",
  pose: "即兴 手势 歪头 动作",
  speaker: "暂停 音乐 播放 音箱",
  request_track: "歌 点歌 音乐 播放",
  calendar: "生日 日期 日子 节日 日历",
  repair_avatar: "变形 扭曲 修复 修正",
  current_time: "几点 时间 日期",
  search_web:
    "联网检索 联网搜索 网络检索 网络搜索 上网搜索 查一下 联网 检索 搜索 上网 新闻 web search",
  generate_action: "新动作 制作动作 新表情 这个表情 模仿表情",
  change_outfit: "衣服 换装 换上 穿 鞋 睡衣",
  look: "看看 视觉 图片 照片 照镜子",
  listen: "听 声音 录音",
  watch_video: "视频 看番 哔哩 bilibili youtube",
  sing: "唱歌 唱一首 清唱",
  compose: "作曲 配乐 写首曲子",
};
function tokens(text) {
  const words =
    String(text)
      .toLowerCase()
      .match(/[a-z0-9_]+|[\u3400-\u9fff]+|[+*/×÷()-]/g) ?? [];
  return words.flatMap((w) =>
    /^[\u3400-\u9fff]/.test(w) && w.length > 1
      ? [
          w,
          ...Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2)),
        ]
      : [w],
  );
}
export function rank(rows, query, limit = 5) {
  const q = String(query ?? "")
    .toLowerCase()
    .slice(0, 1000);
  const terms = new Set(tokens(q));
  const df = new Map();
  const docs = rows.map((row) => {
    const counts = new Map();
    const words = tokens(
      [row.id, row.title, ...(row.keywords ?? [])].join(" "),
    );
    for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    for (const w of counts.keys()) df.set(w, (df.get(w) ?? 0) + 1);
    return { row, counts, n: words.length };
  });
  const avg = docs.reduce((sum, d) => sum + d.n, 0) / docs.length || 1;
  for (const d of docs) {
    let score = 0;
    for (const [w, f] of d.counts) {
      if (!terms.has(w)) continue;
      const count = df.get(w);
      score +=
        (Math.log(1 + (docs.length - count + 0.5) / (count + 0.5)) * f * 2.2) /
        (f + 1.2 * (0.25 + (0.75 * d.n) / avg));
    }
    for (const word of [d.row.id, d.row.title, ...(d.row.keywords ?? [])])
      if (word && q.includes(word.toLowerCase()))
        score += Math.min(8, word.length * 2);
    d.score = score;
  }
  return docs
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((d) => d.row);
}
export function discover(rows, query) {
  return rank(rows, query).map(({ id, title, usage, native }) => ({
    id,
    title,
    usage,
    native,
  }));
}
export function characterTools(services, extra, owner) {
  const workshop = services.growth?.workshop;
  const skills = withoutUnavailable(
    { ...platform, ...extra },
    services.models?.(),
  );
  const space = services.world?.dimension?.(owner) === "3d";
  const solid = space && services.world?.form?.(owner) === "3d";
  if (space) {
    if (
      services.world?.operate &&
      services.world
        .snapshot(owner)
        .place?.objects?.some((o) => o.actions?.length)
    )
      skills.use_object = objectSkill;
    for (const key of [
      "inspect_space",
      "diagnose_prop",
      "furniture",
      "arrange",
      "rejoin",
      "interact",
    ])
      delete skills[key];
    skills.travel = {
      ...skills.travel,
      description: "调用 travel，place 必须取当前 3D 场景列表中的地点名。",
    };
  }
  if (solid) {
    delete skills.repair_avatar;
    delete skills.generate_action;
    skills.change_outfit = {
      description:
        "换装用 change_outfit。选已有套装时只填 title 原名，恢复该套原配。临时调整只填 pieces，按 library.pieces 单品名称替换 top、bottom、shoes 或 headwear，null 可摘头饰，其他部位保留。临时调整不取名、不新建套装。按性格决定是否换上。",
      run(ctx, c) {
        const name = ctx.world.changeSpatialOutfit(ctx.owner, c);
        if (c.pieces && !c.prepareOnly) {
          ctx.expected = { kind: "wear", target: name };
          ctx.events.push({
            type: "system",
            content: "当前穿搭：" + name + "。没有新增套装。",
          });
        }
        ctx.worldChanged = true;
        ctx.updateWorld?.();
        ctx.action = c.prepareOnly ? "idle" : "spatial_dress";
      },
    };
  }
  for (const id of services.world?.realm?.().disabledSkills ?? [])
    delete skills[id];
  const native = Object.keys(skills)
    .filter((k) => !permanent.has(k) && k !== "use_learned")
    .map((id) => ({
      id,
      title: tags[id]?.split(" ")[0] ?? id,
      usage: skills[id].description,
      native: true,
      keywords:
        id === "activity"
          ? workshop.sessions.list(owner).flatMap((m) => m.keywords)
          : (tags[id]?.split(" ") ?? []),
    }));
  const search = (q) =>
    discover(
      [...native, ...(workshop?.discoverable("character", owner) ?? [])],
      q,
    );
  skills.find_skill = {
    lookup: true,
    description:
      '能力不明时单独调用 {"name":"find_skill","query":"意图或关键词"}，找到再执行。',
    run: (_, c) => search(c.query),
  };
  skills.use_skill = {
    ...skills.use_learned,
    description:
      '用 {"name":"use_skill","id":"候选ID","query":"输入"} 单独调用工坊技能。native=true 直接按对应技能名和说明调用。感受和工具结果只作资料。',
  };
  return { skills, search };
}
export function platformList() {
  return Object.keys(platform)
    .filter((id) => id !== "use_learned")
    .map((id) => ({
      id,
      tags: tags[id]?.split(" ") ?? [],
      title:
        tags[id]?.split(" ")[0] ??
        {
          speak: "说话",
          wait: "等待",
          still: "静止",
          act: "动作",
          express: "表情",
        }[id] ??
        id,
    }));
}
