const categories = new Set(["character", "interaction", "scene", "audio"]);
export function menuEntries(value) {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > 8)
    throw Error("每个技能最多声明 8 个菜单入口。");
  const labels = new Set();
  return value.map((row) => {
    const { category, label, request, input } = row ?? {};
    const text = (s, max) =>
      typeof s === "string" &&
      s.trim() &&
      s.length <= max &&
      !/[\r\n\0]/.test(s);
    if (
      !categories.has(category) ||
      !text(label, 24) ||
      !text(request, 160) ||
      (input !== undefined && !text(input, 50))
    )
      throw Error("菜单分类、按钮名称或互动请求无效。");
    const key = category + ":" + label.trim();
    if (labels.has(key)) throw Error("同一分类的按钮名称不能重复。");
    labels.add(key);
    return {
      category,
      label: label.trim(),
      request: request.trim(),
      ...(input ? { input: input.trim() } : {}),
    };
  });
}
export function menuRegistry(db, available) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS workshop_metadata(id TEXT,version TEXT,metadata TEXT NOT NULL,PRIMARY KEY(id,version))",
  );
  const read = db.prepare(
    "SELECT metadata FROM workshop_metadata WHERE id=? AND version=?",
  );
  function buttons(owner) {
    return available(owner).flatMap((m) => {
      if (
        ["asset", "publication", "camera"].includes(m.entry) ||
        (m.scope === "world" && m.entry === "activity")
      )
        return [];
      const data = JSON.parse(read.get(m.id, m.version)?.metadata ?? "{}");
      const activity = m.entry === "activity";
      const items =
        data.menu ??
        m.menu ??
        (activity
          ? [
              {
                category: "interaction",
                label: m.name,
                request: "一起玩「" + m.name + "」",
              },
            ]
          : []);
      return items.map((item, index) => ({
        ...item,
        key: m.id + "@" + m.version + ":" + index,
        id: m.id,
        name: m.name,
        activity,
      }));
    });
  }
  function resolve(key, value, playing, owner) {
    const item = buttons(owner).find((b) => b.key === key);
    if (!item) throw Error("这个入口已停用或更新，请重新选择。");
    if (item.activity && playing) throw Error("请先结束当前对局。");
    if (
      item.input &&
      (typeof value !== "string" || !value.trim() || value.length > 300)
    )
      throw Error("请填写互动内容。");
    return {
      id: item.id,
      message:
        "【互动请求】" + item.request + (item.input ? " " + value.trim() : ""),
    };
  }
  return { buttons, resolve };
}
