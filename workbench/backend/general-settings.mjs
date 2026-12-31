import {
  defaultSceneObjects,
  maxSceneObjects,
} from "../../src/modules/world/object-limits.mjs";
import { defaultRepairLimit } from "../../src/modules/avatar/motion/repair-limit.mjs";
const fields = {
  speechLimit: {
    label: "每轮最多说几句",
    min: 1,
    max: 50,
    initial: 10,
    unit: "句",
    hint: "说多说少由角色决定，连续发言合计不超过这个数。",
  },
  idleMinutes: {
    label: "多久没收到消息后主动想一想",
    min: 0,
    max: 1440,
    initial: 10,
    unit: "分钟",
    hint: "仅在当前聊天页可见且空闲时唤醒。可能产生模型费用，填 0 关闭。",
  },
  offlineMinutes: {
    label: "对话中断多久后补全生活经历",
    min: 0,
    max: 1440,
    initial: 5,
    unit: "分钟",
    hint: "从每位角色上次私聊或世界对话起，按世界时间计时。超过这个间隔，返回工作台或再次发消息时只补算空白时段。生活推演每次每位角色最多调用一次模型。每段睡眠的记忆整理和反思另外计费。填 0 关闭推演。",
  },
  offlineModel: {
    label: "离线生活推演方式",
    min: 0,
    max: 1,
    initial: 0,
    unit: "",
    hint: "本地推演结合角色作息和当时的身体感受。灵魂模型还会读取性格、计划、近期生活记录、场景和可用物品，不发送聊天原文。",
  },
  bondLimit: {
    label: "单轮好感度变化上限",
    min: 0,
    max: 10,
    initial: 3,
    unit: "点",
    hint: "每位角色从 0 开始，范围 −100 到 100。由角色判断是否变化。填 0 暂停变化，保留已有关系。",
  },
  historyLimit: {
    label: "保留最近多少条原话",
    min: 10,
    max: 300,
    initial: 100,
    unit: "条",
    hint: "清醒时的原话上限。睡眠整理后保留最近 12 条及未整理的原话，较早的内容使用摘要。聊天记录仍可回看。",
  },
  memoryMiB: {
    label: "每个角色的记忆容量",
    min: 1,
    max: 16384,
    initial: 1024,
    unit: "MiB",
    hint: "1024 MiB 为 1 GiB。各角色独立计算，调低后会淘汰较弱的记忆。聊天原文和音频另计。",
  },
  sleepMinutes: {
    label: "每次睡多久",
    min: 1,
    max: 1440,
    initial: 480,
    unit: "分钟",
    hint: "睡眠期间暂停主动思考。入睡后需点击唤醒，或等到睡眠结束。",
  },
  memoryModel: {
    label: "睡眠时使用灵魂模型整理",
    min: 0,
    max: 1,
    initial: 1,
    unit: "",
    hint: "1 在线和离线推演中的每次入睡均按批整理，随后进行人格与关系反思，中断后自动续跑，可能产生费用。0 仅在本机提取摘要，保留已有的性格倾向和关系。",
  },
  sceneLayerLimit: {
    label: "每个新场景的独立物件上限",
    min: 0,
    max: maxSceneObjects,
    initial: defaultSceneObjects,
    unit: "件",
    hint: "天理按需拆分，上限 0 至 999 件，默认 10 件。装饰物直接绘入背景。独立物件每件最多额外生图一次、检视两次。填 0 仅生成背景与环境特效。",
  },
  furnitureRepairLimit: {
    label: "家具自动修正次数",
    min: 0,
    max: 10,
    initial: defaultRepairLimit,
    unit: "次",
    hint: "天理根据检视反馈调整摆放或重绘。每次修正可能产生模型费用。填 0 关闭自动修正，未通过时保留原布置。",
  },
  avatarRepairLimit: {
    label: "角色生成自动修正次数",
    min: 0,
    max: 10,
    initial: defaultRepairLimit,
    unit: "次",
    hint: "角色建模、三视图宽度校准、动作校正和新衣试穿共用。宽度偏差超过 5% 时在本机校准、复测。每次服装修正可能重新生图和检视，填 0 关闭自动修正。",
  },
  outfitRegenerationLimit: {
    label: "服装重新生成次数",
    min: 0,
    max: 10,
    initial: 3,
    unit: "次",
    hint: "局部返修无效时，天理可以从原参考重新生成问题部件。每次占用一次自动修正额度，填 0 只允许局部返修。",
  },
};
export function generalSettings(db, onSave) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS general_settings (name TEXT PRIMARY KEY, value INTEGER NOT NULL)",
  );
  const read = db.prepare("SELECT value FROM general_settings WHERE name=?");
  const write = db.prepare(
    "INSERT INTO general_settings VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
  );
  function values() {
    return Object.fromEntries(
      Object.entries(fields).map(([key, spec]) => [
        key,
        read.get(key)?.value ?? spec.initial,
      ]),
    );
  }
  async function api(req, res, next) {
    if (req.url !== "/api/settings/general") return next();
    function send(status, data) {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    }
    if (req.method === "GET") return send(200, { fields, values: values() });
    if (
      req.method !== "PUT" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, { error: "请求来源无效" });
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 4096) throw Error();
      }
      const input = JSON.parse(raw);
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        !Object.keys(input).length
      )
        throw Error();
      for (const [key, value] of Object.entries(input)) {
        const field = fields[key];
        if (
          !Object.hasOwn(fields, key) ||
          !Number.isInteger(value) ||
          value < field.min ||
          value > field.max
        )
          throw Error();
      }
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const [key, value] of Object.entries(input)) write.run(key, value);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      onSave?.(input);
      send(200, { fields, values: values() });
    } catch {
      send(400, { error: "保存失败，请检查参数名称和数值范围。" });
    }
  }
  return { api, values };
}
