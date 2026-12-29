import { emptyModels } from "../models/availability.mjs";
const defaults = {
  sing: { style: "auto" },
  compose: { prefix: "" },
  watch_video: { question: "" },
};
export function configObject(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    JSON.stringify(value).length > 8000
  )
    throw Error("独立配置应为 8000 字符以内的 JSON 对象。");
  return value;
}
export function moduleSettings(db, options) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS addon_config(id TEXT PRIMARY KEY, value TEXT NOT NULL)",
  );
  const get = db.prepare("SELECT value FROM addon_config WHERE id=?");
  function read(m) {
    const initial = m.defaults ?? defaults[m.entry] ?? {};
    const own = JSON.parse(get.get(m.id)?.value ?? "{}");
    return {
      defaults: initial,
      config: { ...initial, ...own },
      general: options.general?.() ?? {},
      models: options.models?.() ?? emptyModels,
    };
  }
  function save(m, value) {
    if (value === null)
      db.prepare("DELETE FROM addon_config WHERE id=?").run(m.id);
    else {
      configObject(value);
      if (
        m.entry === "sing" &&
        value.style !== undefined &&
        !["auto", "gentle", "bright", "soft"].includes(value.style)
      )
        throw Error("style 可选 auto、gentle、bright 或 soft。");
      const key =
        m.entry === "compose"
          ? "prefix"
          : m.entry === "watch_video"
            ? "question"
            : null;
      if (
        key &&
        value[key] != null &&
        (typeof value[key] !== "string" || value[key].length > 160)
      )
        throw Error(key + " 应为 160 字以内的文字。");
      db.prepare("INSERT OR REPLACE INTO addon_config VALUES(?,?)").run(
        m.id,
        JSON.stringify(value),
      );
    }
    return read(m);
  }
  function context(m) {
    const { general, config, models } = read(m);
    return {
      general,
      models,
      config,
      async llm(model, prompt, signal) {
        if (!m.steps?.some((s) => s.op === "llm" && s.model === model))
          throw Error("功能没有声明该模型。");
        const client = options.model?.(model);
        if (!client) throw Error("请先配置所需模型。");
        if (!prompt.trim() || prompt.length > 12000)
          throw Error("模型输入为空或过长。");
        return (
          await client.complete([{ role: "user", content: prompt }], signal)
        ).slice(0, 4000);
      },
    };
  }
  return { read, save, context };
}
export function expand(text, values) {
  return text.replace(
    /\{(query|general|config|data|models)(\.[\w.-]+)?\}/g,
    (_, root, suffix) => {
      let v = values[root];
      if (suffix)
        for (const key of suffix.slice(1).split(".")) {
          if (!v || typeof v !== "object" || !Object.hasOwn(v, key))
            throw Error("找不到配置或结果：" + root + suffix);
          v = v[key];
        }
      return typeof v === "string" ? v : JSON.stringify(v ?? "");
    },
  );
}
