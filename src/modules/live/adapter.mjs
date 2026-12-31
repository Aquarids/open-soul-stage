export function liveAdapter(pkg) {
  const a = pkg.adapter;
  if (
    pkg.id !== "soulstage.skill.bilibili-live" ||
    pkg.scope !== "world" ||
    pkg.steps ||
    pkg.body ||
    a?.protocol !== "bilibili-open-live-v2" ||
    !["start", "heartbeat", "end"].every(
      (route) => a.routes?.[route] === "/v2/app/" + route,
    ) ||
    !Number.isInteger(a.heartbeat?.socket) ||
    a.heartbeat.socket < 5 ||
    a.heartbeat.socket > 20 ||
    a.heartbeat.project !== 20 ||
    a.help !== "https://play-live.bilibili.com/" ||
    a.coinsPerYuan !== 1000 ||
    !["chat", "gift", "sc", "delete", "end"].every((k) =>
      Object.values(a.commands ?? {}).includes(k),
    ) ||
    !Object.entries(a.commands).every(
      ([c, v]) =>
        /^BLIVE_OPEN_PLATFORM_[A-Z_]+$/.test(c) &&
        ["chat", "gift", "sc", "delete", "end"].includes(v),
    ) ||
    !Array.isArray(a.fields?.viewer) ||
    !a.fields.viewer.length ||
    ![
      ...a.fields.viewer,
      ..."name chat gift quantity paid unitPrice actualPrice sc scPrice scId retracted event"
        .split(" ")
        .map((k) => a.fields[k]),
    ].every((k) => typeof k === "string" && /^[a-z][a-z0-9_]{0,40}$/.test(k))
  )
    throw Error("直播适配包无效");
  return a;
}
export const clean = (v, n = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\p{Cc}\p{Cf}]/gu, " ")
        .trim()
        .slice(0, n)
    : "";
export function decodeMessage(adapter, { cmd, data: d }) {
  const type = adapter.commands[cmd],
    f = adapter.fields;
  if (type === "end") return { type };
  if (!d || !type) return;
  if (type === "delete")
    return {
      type,
      ids: Array.isArray(d[f.retracted]) ? d[f.retracted].map(String) : [],
    };
  const id = f.viewer.map((k) => d[k]).find((v) => v && v !== "0");
  const uid = clean(String(id ?? ""), 128);
  if (!uid) return;
  const name = clean(d[f.name], 32) || "观众";
  const scId = type === "sc" ? String(d[f.scId] ?? "") : "";
  const eventId = clean(String(d[f.event] || scId || ""), 128);
  const common = { type, uid, name, eventId, scId };
  if (type === "gift") {
    const quantity = Number(d[f.quantity]),
      gift = clean(d[f.gift], 48);
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 1000000 ||
      !gift
    )
      return;
    const paid = [true, 1, "1"].includes(d[f.paid]);
    const price = paid ? Number(d[f.actualPrice] || d[f.unitPrice]) : 0;
    if (
      !Number.isSafeInteger(price) ||
      price < 0 ||
      !Number.isSafeInteger(price * quantity)
    )
      return;
    return {
      ...common,
      text: "",
      quantity,
      gift,
      value: (price * quantity) / adapter.coinsPerYuan,
    };
  }
  const text = clean(d[type === "sc" ? f.sc : f.chat]);
  const value = type === "sc" ? Number(d[f.scPrice]) : 0;
  if (text && Number.isFinite(value) && value >= 0)
    return { ...common, text, value };
}
export function mockMessage(adapter, input, id) {
  const { type, name, uid, text, gift, quantity, value } = input;
  if (!["chat", "gift", "sc"].includes(type)) throw Error("未知模拟事件");
  const f = adapter.fields;
  const result = decodeMessage(adapter, {
    cmd: Object.keys(adapter.commands).find(
      (k) => adapter.commands[k] === type,
    ),
    data: {
      [f.viewer[0]]: clean(uid, 48) || clean(name, 32),
      [f.name]: name,
      [f.event]: id,
      [f.chat]: text,
      [f.sc]: text,
      [f.scId]: id,
      [f.scPrice]: value,
      [f.gift]: gift,
      [f.quantity]: quantity,
      [f.paid]: value > 0,
      [f.unitPrice]: Math.round(value * adapter.coinsPerYuan),
    },
  });
  if (!result) throw Error("请检查观众、内容、数量和金额");
  return result;
}
