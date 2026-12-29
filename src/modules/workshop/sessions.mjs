import { randomUUID } from "node:crypto";
import { advance, startBoard, suggestions } from "./activity.mjs";
const coordinate = (size, i) =>
  String.fromCharCode(65 + (i % size)) + (1 + Math.floor(i / size));
function notation(s, i) {
  if (s.layout === "river")
    return coordinate(9, Math.floor(i / 90)) + "→" + coordinate(9, i % 90);
  if (s.layout === "territory" && i === 81) return "停一手";
  return coordinate(s.size, i);
}
const requireState = (ok, text) => {
  if (!ok) throw Object.assign(Error(text), { code: "activity_state" });
};
export function interactionSessions(db, available, notify = () => {}) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS activity_sessions(owner TEXT PRIMARY KEY,body TEXT NOT NULL)",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS activity_scores(owner TEXT,activity TEXT,score TEXT NOT NULL,PRIMARY KEY(owner,activity))",
  );
  const scores = db.prepare(
    "SELECT score FROM activity_scores WHERE owner=? AND activity=?",
  );
  const get = db.prepare("SELECT body FROM activity_sessions WHERE owner=?");
  const put = db.prepare(
    "INSERT OR REPLACE INTO activity_sessions VALUES(?,?)",
  );
  const read = (owner) => JSON.parse(get.get(owner)?.body ?? "null");
  const list = (owner) =>
    available(owner)
      .filter((m) => m.entry === "activity" && m.scope !== "world")
      .map(({ id, name, keywords, usage }) => ({ id, name, keywords, usage }));
  function find(id, owner) {
    return available(owner).find(
      (m) => m.entry === "activity" && m.scope !== "world" && m.id === id,
    );
  }
  function snapshot(owner) {
    const s = read(owner);
    if (!s) return null;
    const spec = find(s.id, owner);
    if (!spec && s.winner) return null;
    const theme =
      spec &&
      available(owner).find((m) => m.id === spec.asset && m.entry === "asset")
        ?.theme;
    return {
      ...s,
      options: undefined,
      dimension: spec?.worlds?.[0] ?? "2d",
      theme,
      unavailable: !theme || spec.version !== s.version,
    };
  }
  function focus(owner) {
    const s = snapshot(owner);
    if (!s || s.unavailable) return;
    const { name, size, revision, winner, paused, moves, turn, score, id } = s;
    const result = winner
      ? ["", "对方胜", "你胜", "平局"][winner]
      : paused
        ? "暂停"
        : turn === 2
          ? "轮到你"
          : "等对方";
    const view = {
      turn,
      winner,
      paused,
      size,
      id,
      name,
      revision,
      result,
      score,
      count: moves.length,
      last: moves.length ? notation(s, moves.at(-1)) : null,
    };
    if (s.layout) {
      view.detail = s.detail;
      view.side = s.layout === "river" ? "你执黑，在上方，对方执红" : "你执白";
      view.board = Array.from({ length: s.cells.length / size }, (_, j) =>
        s.cells
          .slice(j * size, j * size + size)
          .map(
            (v) =>
              (s.layout === "river" ? "·车马相仕帅炮兵車馬象士将砲卒" : "·●○")[
                v
              ],
          )
          .join(""),
      );
    }
    view.moves = moves.map((n) => notation(s, n)).join(" ");
    if (!winner && !paused && turn === 2) {
      view.options = s.candidates.map((m) => ({
        ...m,
        point: notation(s, m.index),
      }));
    }
    return view;
  }
  function apply(owner, actor, action) {
    requireState([1, 2].includes(actor), "未知参与者");
    const { op, index, revision, id } = action;
    let old = read(owner);
    if (old?.winner && !find(old.id, owner)) old = null;
    requireState(revision === (old?.revision ?? null), "局面已变化，请刷新");
    const spec = find(op === "start" ? id : old?.id, owner);
    let s = old;
    if (op === "leave") {
      requireState(old, "没有进行中的互动");
      db.prepare("DELETE FROM activity_sessions WHERE owner=?").run(owner);
      notify(owner, { op, actor, name: old.name });
      return null;
    }
    requireState(spec, "互动未安装或已停用");
    if (op === "start") {
      requireState(actor === 2 && (!old || old.winner), "已有互动，请先结束");
      s = {
        id: spec.id,
        version: spec.version,
        name: spec.name,
        size: spec.size,
        paused: false,
        score: JSON.parse(scores.get(owner, id)?.score ?? "[0,0,0,0]"),
        ...startBoard(spec),
      };
    } else {
      requireState(
        old && old.version === spec.version,
        "互动已更新，请退出后重新开始",
      );
      requireState(!s.winner, "本局已结束");
      if (op === "pause" || op === "resume") {
        requireState(s.paused === (op === "resume"), "暂停状态已变化");
        s.paused = op === "pause";
      } else if (op === "resign") s.winner = 3 - actor;
      else if (op === "undo") {
        requireState(
          actor === 2 && s.moves.length && !s.paused,
          "当前不能悔棋",
        );
        Object.assign(
          s,
          s.moves
            .slice(0, s.turn === 1 ? -2 : -1)
            .reduce((b, n) => advance(spec, b, n), startBoard(spec)),
        );
      } else {
        requireState(
          op === "move" && !s.paused && s.turn === actor,
          "当前不能落子",
        );
        Object.assign(s, advance(spec, s, index));
      }
    }
    s.revision = randomUUID();
    s.candidates =
      !s.winner && s.turn === 2 && !s.paused ? suggestions(spec, s) : [];
    db.exec("SAVEPOINT board_state");
    try {
      if (s.winner) {
        s.score[s.winner]++;
        db.prepare("INSERT OR REPLACE INTO activity_scores VALUES(?,?,?)").run(
          owner,
          s.id,
          JSON.stringify(s.score),
        );
      }
      put.run(owner, JSON.stringify(s));
      db.exec("RELEASE board_state");
    } catch (error) {
      db.exec("ROLLBACK TO board_state;RELEASE board_state");
      throw error;
    }
    notify(owner, {
      op,
      actor,
      name: s.name,
      winner: s.winner,
      count: s.moves.length,
    });
    return s;
  }
  function user(owner, action) {
    requireState(
      ["pause", "resume", "leave", "move", "resign"].includes(action?.op),
      "未知互动操作",
    );
    const state = apply(owner, 1, action);
    const event =
      action.op === "move"
        ? "落在 " + notation(state, action.index)
        : {
            pause: "暂停对局",
            resume: "继续对局",
            leave: "离开棋盘",
            resign: "认输",
          }[action.op];
    return "【互动现场】" + (state?.name ?? "") + " · 对方" + event;
  }
  return { list, snapshot, focus, user, apply };
}
export const activitySkill = {
  description:
    '使用 activity 参与当前互动。愿意开始时调用 {"name":"activity","op":"start","id":"对应ID"}。轮到你时调用 {"name":"activity","op":"move","index":数字}，按候选的 index 选择。也可以 pause、resume、undo、resign、leave。可搭配 speak。不要把动作写成台词。',
  run(ctx, call) {
    const panel = ctx.here.activity;
    const revision = panel?.revision ?? null;
    const s = ctx.growth.workshop.sessions.apply(ctx.owner, 2, {
      ...call,
      revision,
    });
    ctx.worldChanged = true;
    ctx.updateWorld?.();
    if (s?.winner) ctx.activityFinished = true;
    if (s?.winner)
      ctx.events.push({
        type: "system",
        content: s.name + " · " + ["", "你赢了", "角色获胜", "平局"][s.winner],
      });
  },
};
