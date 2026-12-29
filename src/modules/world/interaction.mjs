import { inventory } from "./inventory.mjs";
import { bounded } from "../../core/interaction/bounded.mjs";
import { handoffMode, handoffPlan } from "./handoff.mjs";
import { randomUUID } from "node:crypto";
import { checkedImage } from "../../adapters/models/images.mjs";
import { avatarSkills } from "../../skills/avatar/skills.mjs";
import { visualReview } from "../../skills/avatar/performance.mjs";
const png = (bytes) =>
  "data:image/png;base64," + Buffer.from(bytes).toString("base64");
const clean = (s, n) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const itemKey = (name) =>
  name
    .normalize("NFKC")
    .replace(/^一[个盘杯份碗盒支束件双张块朵]/, "")
    .trim();
const art =
  "参考图中同一个原创角色，保留面部、发饰、发色、尾巴、体型、衣服、鞋和细致的二次元画风。真透明背景 PNG，无边框、文字、地面、白边或场景。手臂连接自然，手指和道具接触正确。";
import { ensurePresence } from "./presence.mjs";
export function interactionService(db, models, worker, options = {}) {
  ensurePresence(db);
  db.exec(`CREATE TABLE IF NOT EXISTS stage_art(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 costume TEXT NOT NULL,kind TEXT NOT NULL,name TEXT NOT NULL,brief TEXT NOT NULL,
 parent TEXT,bytes BLOB NOT NULL,review TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS stage_assets ON stage_art(owner,costume,kind);
`);
  const stock = inventory(db, options);
  const jobs = new Map(),
    making = new Map(),
    failures = new Map();

  const skills = options.skills ?? avatarSkills(models, worker);
  const costume =
    options.costume ??
    ((owner) => {
      const row = db
        .prepare(
          "SELECT m.version,c.id FROM avatar_models m LEFT JOIN wardrobe w ON w.owner=m.profile LEFT JOIN creations c ON c.id=w.selected AND c.owner=m.profile AND c.base=m.version AND c.status='ready' WHERE m.profile=?",
        )
        .get(owner);
      return row?.id ?? row?.version;
    });
  const reference =
    options.reference ??
    (async (owner, key) => {
      const row = db
        .prepare(
          "SELECT reference FROM creations WHERE owner=? AND id=? AND status='ready'",
        )
        .get(owner, key);
      if (row?.reference) return png(row.reference);
      if (row && options.portrait) return options.portrait(owner, key);
      return db
        .prepare(
          "SELECT r.image FROM avatar_refs r JOIN avatar_workspace w ON w.profile=r.profile AND w.model_ref=r.id WHERE w.profile=?",
        )
        .get(owner)?.image;
    });
  const find = (owner, id) =>
    db
      .prepare("SELECT * FROM stage_art WHERE owner=? AND id=? AND costume=?")
      .get(owner, id, costume(owner));
  function snapshot(owner) {
    const key = costume(owner);
    const state = db
      .prepare("SELECT away,held FROM stage_presence WHERE owner=?")
      .get(owner);
    const busy = jobs.get(owner);
    const { items } = stock.view(owner, key, state?.held);
    return {
      items,
      lastFailure: failures.get(owner),
      held: items.find((x) => x.id === state?.held) ?? null,
      away: busy?.away || state?.away || null,
      phase: busy?.phase ?? null,
    };
  }
  function set(owner, away, held) {
    db.prepare("INSERT OR REPLACE INTO stage_presence VALUES(?,?,?)").run(
      owner,
      away || null,
      held || null,
    );
  }
  async function generate(owner, kind, name, brief, parent, notify, away) {
    const key = costume(owner);
    if (!key) throw Error("缺少角色模型");
    const source = parent
      ? png(find(owner, parent).bytes)
      : await reference(owner, key);
    if (!source) throw Error("缺少角色参考图");
    const job = {
      away,
      phase: kind === "carry" ? "正在准备" + name : "正在准备递送动作",
    };
    const gate = Promise.withResolvers();
    job.done = gate.promise;
    jobs.set(owner, job);
    const deadline = AbortSignal.timeout(options.timeout ?? 360000);
    try {
      notify();
      const plan = handoffPlan(kind, name, brief);
      const task = art + plan.draw;
      const image = await bounded(skills.draw(task, source, false), deadline);
      job.phase = "正在检查" + name;
      notify();
      const review = await bounded(
        visualReview(models.sight.client(), plan.review, [source, image]),
        deadline,
      );
      if (costume(owner) !== key) throw Error("穿搭已变化");
      const id = randomUUID();
      db.prepare("INSERT INTO stage_art VALUES(?,?,?,?,?,?,?,?,?,?)").run(
        id,
        owner,
        key,
        kind,
        name,
        brief,
        parent ?? null,
        checkedImage(image).bytes,
        review,
        Date.now(),
      );
      failures.delete(owner);
      return id;
    } catch (err) {
      failures.set(owner, {
        kind,
        name,
        reason: err.review ? err.message : "制作没有完成",
        at: Date.now(),
      });
      throw err;
    } finally {
      jobs.delete(owner);
      gate.resolve();
    }
  }
  async function run(owner, call, notify = () => {}) {
    const active = making.get(owner);
    if (
      jobs.has(owner) &&
      !(
        call.operation === "make" &&
        active &&
        itemKey(active.name) === itemKey(clean(call.item, 60))
      )
    )
      throw Error("正在准备其他物品");
    const before = snapshot(owner),
      op = call.operation;
    const name = clean(call.item, 60),
      brief = clean(call.description, 360);
    const target = call.id
      ? before.items.find((x) => x.id === call.id)
      : (before.items.find((x) => itemKey(x.name) === itemKey(name)) ??
        (op === "offer" &&
        before.held &&
        (!name ||
          before.held.name.includes(name) ||
          name.includes(before.held.name))
          ? before.held
          : null));
    if (op === "leave") {
      set(owner, brief || "暂时离开", before.held?.id);
      return { action: "stage:leave", message: "已离开镜头。" };
    }
    if (op === "return") {
      set(owner, null, before.held?.id);
      return { action: "stage:return", message: "已回到镜头前。" };
    }
    if (op === "consume") {
      const item = target ?? (!call.id && !name ? before.held : null);
      const remaining = stock.consume(owner, item, call.amount);
      return {
        action:
          remaining && item.id === before.held?.id
            ? "stage:carry:" + item.id
            : "idle",
        message: remaining
          ? "剩余 " + Math.round(remaining * 100) + "%"
          : "这份食物或饮料已经用完。",
      };
    }
    if (op === "put_down") {
      stock.putDown(owner, before.held?.id);
      set(owner, null, null);
      return { action: "stage:put_down", message: "手中已放空。" };
    }
    if (op === "make" || op === "pick_up") {
      if (!target && (op === "pick_up" || !name))
        throw Error("没有找到指定物品");
      let id = target?.id;
      if (!id) {
        const task = active ?? {
          name,
          ready: generate(
            owner,
            "carry",
            name,
            brief,
            null,
            notify,
            call.offscreen === false ? null : "准备" + name,
          ),
        };
        making.set(owner, task);
        try {
          id = await task.ready;
        } finally {
          if (making.get(owner) === task) making.delete(owner);
        }
      }
      stock.register(owner, id, target?.name ?? name, call.consumable === true);
      if (call.prepareOnly)
        return {
          action: "idle",
          id,
          message: "已备好「" + name + "」，可按需拿取。",
        };
      set(owner, null, id);
      return {
        action: "stage:carry:" + id,
        id,
        message: "已拿好「" + (target?.name ?? name) + "」，可以展示。",
      };
    }
    if (op === "offer" && target && target.id === before.held?.id) {
      const frame = async (kind, parent) => {
        const old = db
          .prepare(
            "SELECT id FROM stage_art WHERE owner=? AND parent=? AND kind=? AND brief=?",
          )
          .get(owner, parent, kind, brief);
        return (
          old?.id ??
          (await generate(owner, kind, target.name, brief, parent, notify))
        );
      };
      const whole = handoffMode(call) === "whole";
      const lift = whole ? target.id : await frame("lift", target.id);
      const id = await frame(whole ? "whole" : "offer", lift);
      set(owner, null, target.id);
      return {
        action: "stage:offer:" + id + ":" + lift,
        id,
        lift,
        message: "已准备好递送「" + target.name + "」的动作。",
      };
    }
    throw Error("需要先拿起物品");
  }
  return {
    absent(owner) {
      const state = db
        .prepare("SELECT held FROM stage_presence WHERE owner=?")
        .get(owner);
      return stock.view(owner, costume(owner), state?.held).absent;
    },
    snapshot,
    waiting: (owner) => jobs.get(owner)?.done,
    run,

    image: (owner, id) => find(owner, id)?.bytes,
  };
}
