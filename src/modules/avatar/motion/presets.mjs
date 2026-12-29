import { validateClip } from "./custom.mjs";

const registry = [];
function add(kind, id, label, aliases, duration, ...beats) {
  const clip = validateClip(
    { duration, frames: beats.map(([t, values]) => ({ t, ...values })) },
    kind,
  );
  registry.push({ kind, id, label, aliases: aliases.split(" "), clip });
}
const face = (...args) => add("expression", ...args);
const act = (...args) => add("action", ...args);
const shut = (amount) => ({ closeL: amount, closeR: amount });
const delighted = {
  smile: 0.95,
  brow: 0.42,
  head: -5,
  gazeY: 0.22,
  ...shut(0.16),
};
face(
  "happy",
  "开心",
  "喜 高兴 欢喜 喜悦 happy joy",
  2.5,
  [0.16, { brow: 0.68, open: 0.22, gazeY: 0.28 }],
  [0.35, delighted],
  [0.61, { ...delighted, head: 3, nod: 0.44 }],
  [0.8, { smile: 0.76, brow: 0.2 }],
);
const glare = {
  scowl: 1,
  brow: -0.78,
  frown: 0.9,
  nod: 0.42,
  gazeY: 0.32,
  ...shut(0.22),
};
face(
  "angry",
  "生气",
  "怒 愤怒 恼火 不高兴 angry mad",
  2.9,
  [0.16, { scowl: 0.6, frown: 0.55, brow: -0.35 }],
  [0.29, glare],
  [0.52, { ...glare, head: 3, nod: 0.16 }],
  [0.76, { ...glare, gazeX: -0.48, head: -4 }],
);
const sorrow = {
  scowl: -0.95,
  brow: 0.14,
  frown: 1,
  nod: 0.9,
  gazeY: -0.78,
  head: 6,
  ...shut(0.33),
};
face(
  "sad",
  "难过",
  "哀 悲伤 伤心 失落 悲哀 sad sorrow",
  3.5,
  [0.2, { scowl: -0.65, frown: 0.73, gazeX: -0.38, gazeY: -0.36 }],
  [0.44, sorrow],
  [0.62, { ...sorrow, ...shut(0.98) }],
  [0.79, { ...sorrow, head: 3 }],
);
const laugh = { smile: 1, ...shut(1), open: 0.84, nod: -0.8, brow: 0.45 };
face(
  "laugh",
  "开怀大笑",
  "乐 大笑 哈哈 开心大笑 快乐 laugh laughter",
  2.65,
  [0.14, { smile: 0.87, open: 0.3, brow: 0.46 }],
  [0.29, laugh],
  [0.4, { ...laugh, open: 0.39, nod: 0.34 }],
  [0.52, { ...laugh, head: 4 }],
  [0.64, { ...laugh, open: 0.35, nod: 0.26 }],
  [0.77, { ...laugh, head: -3, open: 0.61 }],
  [0.9, { smile: 0.85 }],
);
face(
  "surprised",
  "惊讶",
  "惊 吃惊 震惊 惊喜 surprise",
  2.25,
  [0.1, { brow: 1, open: 0.76, nod: -0.9 }],
  [0.36, { brow: 0.95, open: 0.55, nod: -0.56 }],
  [0.54, { brow: 0.65, open: 0.35, gazeX: 0.32 }],
  [0.71, { brow: 0.36, open: 0.12 }],
);
face(
  "pout",
  "委屈",
  "嘟嘴 撅嘴 委屈巴巴 sulk",
  3,
  [0.22, { scowl: -0.75, pout: 1, brow: 0.3 }],
  [0.45, { scowl: -0.9, pout: 1, head: 6, gazeX: 0.57, gazeY: -0.42 }],
  [0.72, { scowl: -0.64, pout: 0.88, head: 4, nod: 0.45 }],
);
face(
  "shy",
  "害羞",
  "羞涩 不好意思 bashful",
  3.2,
  [0.18, { smile: 0.56, brow: 0.3, gazeX: 0.28 }],
  [0.34, { smile: 0.65, head: 7, gazeX: -0.76, gazeY: -0.53, nod: 0.7 }],
  [0.55, { smile: 0.78, head: 9, ...shut(0.99), nod: 0.9 }],
  [0.78, { smile: 0.6, head: 4, gazeX: -0.35, gazeY: 0.21 }],
);
face(
  "confused",
  "疑惑",
  "疑问 困惑 不解 好奇 curious",
  2.9,
  [0.18, { brow: 0.58, gazeX: -0.43 }],
  [0.42, { head: 13, brow: 0.78, open: 0.25, gazeY: 0.26 }],
  [0.69, { head: 12, brow: 0.48, open: 0.12, gazeX: 0.23 }],
);
face(
  "proud",
  "得意",
  "自豪 骄傲 smug",
  2.7,
  [0.2, { smile: 0.72, nod: -0.54 }],
  [0.38, { head: -8, nod: -0.9, smile: 1, brow: 0.47, ...shut(0.38) }],
  [0.69, { head: -7, nod: -0.65, smile: 0.96, gazeX: 0.52 }],
);
face(
  "sleepy",
  "困倦",
  "困了 打哈欠 犯困 yawn",
  3.8,
  [0.21, { nod: 0.55, ...shut(0.48) }],
  [0.4, { head: -6, nod: -0.66, ...shut(1), open: 0.76 }],
  [0.6, { head: -5, nod: -0.95, ...shut(1), open: 0.91 }],
  [0.76, { nod: 0.8, ...shut(0.77), pout: 0.6 }],
);
face(
  "worried",
  "担心",
  "担忧 焦虑 紧张 nervous",
  2.8,
  [0.18, { scowl: -0.85, brow: 0.36, open: 0.17, gazeX: -0.56 }],
  [0.43, { scowl: -0.77, brow: 0.42, frown: 0.8, gazeX: 0.62 }],
  [0.71, { scowl: -0.81, frown: 0.84, nod: 0.48, gazeY: -0.45 }],
);
face(
  "expectant",
  "期待",
  "盼望 兴奋 excited",
  2.7,
  [0.18, { smile: 0.74, brow: 0.65, gazeY: 0.48 }],
  [0.39, { smile: 1, open: 0.32, brow: 0.69, head: -6, nod: -0.35 }],
  [0.68, { smile: 0.94, brow: 0.45, head: 2, gazeY: 0.2 }],
);

act(
  "nod",
  "点头",
  "同意 答应",
  1.85,
  [0.14, { nod: -0.44 }],
  [0.31, { nod: 1, bend: 0.065, ...shut(0.29) }],
  [0.49, { nod: -0.26, smile: 0.5 }],
  [0.66, { nod: 0.84, bend: 0.04, smile: 0.6 }],
  [0.84, { nod: 0.05, smile: 0.5 }],
);
act(
  "shake",
  "摇头",
  "不同意 拒绝",
  2,
  [0.17, { head: -6, gazeX: -0.75, lean: -1 }],
  [0.38, { head: 6, gazeX: 0.74, lean: 1 }],
  [0.58, { head: -4, gazeX: -0.53 }],
  [0.77, { head: 3, gazeX: 0.35 }],
);
act(
  "bow",
  "鞠躬",
  "道谢 行礼 谢谢",
  2.9,
  [0.19, { foreL: -19, foreR: -19 }],
  [
    0.4,
    {
      nod: 1,
      bend: 0.38,
      foreL: -34,
      foreR: -34,
      upperL: -8,
      upperR: -8,
      ...shut(1),
    },
  ],
  [
    0.65,
    {
      nod: 0.96,
      bend: 0.36,
      foreL: -34,
      foreR: -34,
      upperL: -8,
      upperR: -8,
      ...shut(1),
    },
  ],
  [0.84, { foreL: -18, foreR: -18, smile: 0.68 }],
);
const wave = { upperR: 28, foreR: 140, smile: 0.83, head: -4, shift: -0.18 };
act(
  "wave",
  "挥手",
  "招手 打招呼 再见",
  3,
  [0.15, { upperR: 14, foreR: 51, smile: 0.7 }],
  [0.29, { ...wave, wristR: -16 }],
  [0.4, { ...wave, foreR: 125, wristR: 13 }],
  [0.51, { ...wave, wristR: -17 }],
  [0.62, { ...wave, foreR: 124, wristR: 14 }],
  [0.73, { ...wave, wristR: -13 }],
  [0.87, { upperR: 13, foreR: 52, smile: 0.66 }],
);
act(
  "shrug",
  "耸肩",
  "摊手 无奈",
  2.55,
  [0.24, { upperR: 14, upperL: 13, foreR: 34, foreL: 35, brow: 0.48 }],
  [
    0.45,
    {
      upperL: 17,
      upperR: 21,
      foreL: 89,
      foreR: 98,
      head: 7,
      nod: 0.28,
      brow: 0.7,
      wristL: -16,
      wristR: -16,
    },
  ],
  [0.68, { upperL: 15, upperR: 17, foreL: 82, foreR: 90, head: 5, brow: 0.48 }],
);
act(
  "stretch",
  "伸懒腰",
  "伸展 舒展",
  3.8,
  [0.22, { upperL: 22, upperR: 31, foreL: 67, foreR: 69 }],
  [
    0.43,
    {
      upperL: 63,
      upperR: 71,
      foreL: 119,
      foreR: 126,
      lean: -3,
      nod: -0.75,
      ...shut(1),
    },
  ],
  [
    0.66,
    {
      upperL: 65,
      upperR: 68,
      foreL: 124,
      foreR: 122,
      lean: 3,
      nod: -0.8,
      ...shut(1),
    },
  ],
  [0.83, { upperL: 23, upperR: 24, foreL: 44, foreR: 56, smile: 0.65 }],
);
act(
  "listen",
  "侧耳听",
  "倾听 侧耳",
  3.1,
  [0.24, { head: 8, gazeX: 0.42, upperR: 17, foreR: 86 }],
  [0.44, { head: 11, lean: 3, upperR: 14, foreR: 164, wristR: 17, brow: 0.4 }],
  [0.72, { head: 9, lean: 3, upperR: 15, foreR: 163, wristR: 16 }],
);
act(
  "cheer",
  "欢呼",
  "庆祝 加油",
  2.9,
  [0.16, { bend: 0.21, upperL: 9, upperR: 9, foreL: 47, foreR: 47 }],
  [
    0.35,
    {
      upperL: 85,
      upperR: 81,
      foreL: 132,
      foreR: 132,
      smile: 1,
      open: 0.8,
      nod: -0.64,
    },
  ],
  [
    0.47,
    { upperL: 67, upperR: 70, foreL: 121, foreR: 120, smile: 1, open: 0.39 },
  ],
  [
    0.63,
    {
      upperL: 82,
      upperR: 88,
      foreL: 133,
      foreR: 132,
      open: 0.8,
      smile: 1,
      ...shut(0.96),
    },
  ],
  [0.82, { upperL: 21, upperR: 30, foreL: 54, foreR: 64, smile: 0.9 }],
);
act(
  "look_around",
  "左右张望",
  "张望 环顾四周 四处看看",
  3.6,
  [0.14, { gazeX: -0.82 }],
  [0.32, { lean: -3, head: -5, shift: -0.25, gazeX: -0.77 }],
  [0.5, { gazeY: 0.26 }],
  [0.66, { gazeX: 0.79, head: 5, shift: 0.24, lean: 3 }],
  [0.83, { gazeX: 0.58, head: 3 }],
);
export const presets = registry;
export function presetFor(value) {
  if (typeof value !== "string") return;
  const key = value.trim().toLowerCase();
  return registry.find(
    (p) => p.id === key || p.label === key || p.aliases.includes(key),
  );
}
