const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
const stop = new Set(
  "我们 他们 她们 你们 那个 这个 什么 时候 一个 那些 这些 知道 记得 之前 以前 还是 就是 真的 自己 现在 今天 明天 昨天 怎么 这里 那里 可以 喜欢 已经 一起 不是 没有 还有 主人 角色 用户 对方 说过 记住 告诉 为什么 一下 这次 什么样".split(
    " ",
  ),
);
export const normalize = (text) =>
  String(text).normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
export const day = 86400000;
export function terms(text, limit = 24) {
  const result = new Set();
  const add = (v) => {
    if (v.length >= 2 && v.length <= 40 && !stop.has(v)) result.add(v);
  };
  const input = normalize(text).slice(0, 2000);
  for (const { segment, isWordLike } of segmenter.segment(input))
    if (isWordLike) add(segment);
  for (const m of input.matchAll(/[\p{Script=Han}]{2,}/gu)) {
    for (let i = 0; i < m[0].length - 1 && result.size < limit; i++)
      add(m[0].slice(i, i + 2));
  }
  return [
    ...new Set([...entities(input).map(([, v]) => normalize(v)), ...result]),
  ].slice(0, limit);
}
export function entities(text) {
  const found = [];
  const collect = (pattern, kind) => {
    for (const m of text.matchAll(pattern)) found.push([kind, m[1]]);
  };
  collect(
    /(?:我叫|朋友叫|他叫|她叫|名字是|同事叫|同学叫)([\p{Script=Han}]{2,4}|[a-zA-Z]{2,24})(?=[，。、！,.\s]|$)/gu,
    "person",
  );
  collect(
    /(?:来到了|住在|去了|搬到|去过|抵达|我在|一起去)([\p{Script=Han}a-zA-Z]{2,14})(?=[，。、！,.\s]|$)/gu,
    "place",
  );
  collect(
    /(?:^|[，。！？、]|在|到|去|离开|路过|来自|住进|来到)([\p{Script=Han}]{0,7}?(?:书店|公园|车站|码头|医院|学校|大学|剧院|餐厅|咖啡馆|图书馆|博物馆|广场|花园|机场|浴室|客厅|卧室|厨房|公司))/gu,
    "place",
  );
  collect(/[「《“]([^」》”]{2,30})[」》”]/gu, "object");
  return found.slice(0, 8);
}
export function evidence(row) {
  let text = row.content;
  if (row.content_type === "system") {
    try {
      text = JSON.parse(text).content;
    } catch {
      return;
    }
    if (
      !text ||
      /失败|未通过|请重试|尚未|正在准备|正在后台|没有记下|未完成|不可用/.test(
        text,
      )
    )
      return;
  } else if (row.content_type === "action") {
    if (!text || /^(idle|stage:|smile$|wink$)/.test(text)) return;
    text = "角色执行动作 " + text;
  } else if (!["text", "experience"].includes(row.content_type)) return;
  if (!text?.trim()) return;
  const who =
    row.role === "user" ? "用户" : row.role === "assistant" ? "角色" : "事件";
  return {
    id: row.id,
    who,
    text: text.trim(),
    at: row.created_at,
    entities: entities(text),
    important:
      who === "用户" &&
      /记住|别忘|生日|约定|过敏|最喜欢|我叫|我住|不再|改成/.test(text),
  };
}
export function strength(row, now) {
  const span = Math.max(0, row.last_seen - row.first_seen) / day;
  const age = Math.max(0, now - Math.max(row.last_seen, row.accessed)) / day;
  const frequency =
    2 * Math.log2(1 + Math.min(row.mentions, 4 * row.days)) +
    0.45 * Math.log2(1 + row.mentions);
  return (
    frequency +
    3 * Math.log2(1 + row.days) +
    1.6 * Math.log2(1 + span) +
    row.importance * 2 +
    Math.min(2, Math.log2(1 + row.hits) * 0.3) +
    (row.tier === "long" ? 1 : 0) -
    Math.log2(1 + age)
  );
}
export function compact(text, limit = 180) {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= limit) return line;
  return (
    line.slice(0, Math.floor(limit * 0.65)) +
    "…" +
    line.slice(-Math.floor(limit * 0.35))
  );
}
export class LRU {
  constructor(limit = 64) {
    this.limit = limit;
    this.items = new Map();
  }
  get(key, load) {
    let value = this.items.get(key);
    if (value !== undefined) this.items.delete(key);
    else value = load();
    if (value !== undefined) this.items.set(key, value);
    if (this.items.size > this.limit)
      this.items.delete(this.items.keys().next().value);
    return value;
  }
}
