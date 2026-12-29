import { randomUUID } from "node:crypto";
import {
  openTable,
  play,
  chooseCards,
  tableView,
  combinations,
} from "../workshop/landlord.mjs";
import { tool, bool, str } from "../../adapters/models/tools.mjs";
import { dispositionRule } from "../memory/reflection.mjs";
import { characterDetails } from "../../core/character/profile.mjs";
function check(ok, message) {
  if (!ok) throw Error(message);
}
export function worldTables({
  state,
  available,
  lookup,
  clock,
  sleeping,
  save,
  speak,
  enqueue,
}) {
  const waiting = new Map();
  const list = () =>
    available().filter(
      (s) =>
        s.entry === "activity" &&
        s.scope === "world" &&
        s.layout === "landlord",
    );
  const spec = () => list().find((s) => s.id === state.table?.id);
  const present = (id, room) => {
    const m = lookup(id);
    return (
      m && (room === "@world" || (m.room === room && !m.trip)) && !sleeping(id)
    );
  };
  const active = (id) =>
    state.table?.seats
      .slice(1)
      .some((s) => s.id === id && s.status === "accepted") &&
    !["over", "ended"].includes(state.table.phase);
  function end(t, reason) {
    t.phase = "ended";
    t.reason = reason;
    delete t.game;
    t.revision = randomUUID();
  }
  function checkTable(t) {
    if (!t || ["ended", "over"].includes(t.phase)) return;
    if (!spec()) return end(t, "技能或牌桌素材已停用");
    for (const seat of t.seats.slice(1)) {
      if (present(seat.id, t.room)) continue;
      if (t.phase === "invite") {
        seat.status = "left";
        continue;
      }
      end(t, seat.name + "已离开牌桌");
      break;
    }
  }
  function context(id) {
    if (!active(id)) return;
    const t = state.table,
      g = t.game;
    return {
      game: t.name,
      phase: t.phase,
      players: t.seats.map((s, i) => ({
        name: s.name,
        remaining: g?.hands[i].length,
        landlord: g?.landlord === i,
      })),
      current: g && t.seats[g.turn].name,
      previous: g?.last?.kind,
    };
  }
  function snapshot() {
    const t = state.table;
    if (!t) return null;
    const skill = spec();
    if (!skill)
      return {
        name: t.name,
        id: t.id,
        revision: t.revision,
        room: t.room,
        seats: t.seats,
        phase: "ended",
        reason: "牌局技能或素材已停用",
      };
    const theme = available().find((a) => a.id === skill.asset)?.theme;
    const { game, ...metadata } = t;
    const view = game && tableView(game, 0);
    const hint =
      game?.phase === "play" && game.turn === 0
        ? (combinations(game.hands[0], game.last)[0]?.cards ?? [])
        : undefined;
    return { ...metadata, theme, game: view, hint };
  }
  function invite(id, room) {
    check(present(id, room), "请选择频道范围内醒着的居民");
    return { id, name: lookup(id).name, status: "pending" };
  }
  function move(t, index, c) {
    play(t.game, index, c);
    t.revision = t.game.revision;
    t.phase = t.game.phase;
    t.due = clock() + 850;
    if (t.phase === "over") {
      const side = t.game.winner === t.game.landlord ? "地主" : "农民";
      speak(
        lookup(t.seats[1].id),
        t.name + "结束，" + side + "获胜。",
        "action",
      );
    }
  }
  function dispatch(cmd) {
    const t = state.table;
    if (cmd.op === "table_open") {
      const s = list().find((a) => a.id === cmd.skill);
      check(s, "请先安装并启用世界技能及配套素材");
      check(!t || ["over", "ended"].includes(t.phase), "已有一桌正在进行");
      check(
        Array.isArray(cmd.players) &&
          cmd.players.length === 2 &&
          new Set(cmd.players).size === 2,
        "请选择两名不同的居民",
      );
      const seats = [
        { id: "user", name: "你", status: "accepted" },
        ...cmd.players.map((id) => invite(id, cmd.room)),
      ];
      state.table = {
        room: cmd.room,
        id: s.id,
        name: s.name,
        revision: randomUUID(),
        phase: "invite",
        seats,
      };
    } else {
      check(t && t.revision === cmd.revision, "牌局已更新，请查看最新牌面");
      if (cmd.op === "table_close") {
        for (const ctrl of waiting.values()) ctrl.abort();
        delete state.table;
      } else if (cmd.op === "table_replace") {
        check(t.phase === "invite" && [1, 2].includes(cmd.seat), "无效席位");
        const old = t.seats[cmd.seat];
        check(
          ["declined", "left", "error"].includes(old.status),
          "这位居民尚未拒绝",
        );
        check(
          !t.seats.some(
            (s, i) =>
              s.id === cmd.player && (i !== cmd.seat || old.status !== "error"),
          ),
          "请改邀其他居民",
        );
        t.seats[cmd.seat] = invite(cmd.player, t.room);
        t.revision = randomUUID();
      } else if (cmd.op === "table_move") {
        checkTable(t);
        check(t.game && ["play", "bid"].includes(t.phase), "当前未在对局中");
        move(t, 0, cmd);
      } else throw Error("未知牌桌操作");
    }
    save();
  }
  function ask(t, s) {
    const ctrl = new AbortController();
    waiting.set(s, ctrl);
    const run = async ({
      profile,
      client,
      signal,
      affect,
      relationship,
      outlook,
    }) => {
      if (state.table !== t || !t.seats.includes(s) || s.status !== "pending")
        return;
      const [reply] = await client.tools(
        [
          {
            role: "system",
            content:
              dispositionRule +
              "你收到一局斗地主邀请。依据自己的性格、心情、关系和当前意愿独立决定，完全可以拒绝。用 respond 选择，text 只写一句当面答复，不要替别人决定。",
          },
          {
            role: "user",
            content: JSON.stringify({
              self: characterDetails(profile),
              development: outlook?.(t.seats.map((a) => a.id)),
              participants: t.seats.map((a) => ({ id: a.id, name: a.name })),
              affect,
              relationship,
              game: t.name,
              players: t.seats.map((a) => (a.id === "user" ? "访客" : a.name)),
            }),
          },
        ],
        [
          tool("respond", "是否愿意参加这次牌局", { accept: bool, text: str }, [
            "accept",
            "text",
          ]),
        ],
        AbortSignal.any([signal, AbortSignal.timeout(25000)]),
      );
      if (
        signal.aborted ||
        state.table !== t ||
        !t.seats.includes(s) ||
        s.status !== "pending" ||
        !present(s.id, t.room) ||
        t.phase !== "invite"
      )
        return;
      check(
        reply?.name === "respond" && typeof reply.args?.accept === "boolean",
        "未收到决定",
      );
      s.status = reply.args.accept ? "accepted" : "declined";
      s.reply =
        typeof reply.args.text === "string"
          ? reply.args.text.trim().slice(0, 80)
          : "";
      if (s.reply)
        speak(lookup(s.id), s.reply, "speech", undefined, {
          channel: t.room === "@world" ? "world" : "local",
        });
      t.revision = randomUUID();
    };
    enqueue(s.id, { worldTurn: run, signal: ctrl.signal })
      .catch((e) => {
        if (!ctrl.signal.aborted)
          console.warn("[world-invite]", s.id, e?.code ?? e?.name);
      })
      .finally(() => {
        waiting.delete(s);
        if (state.table !== t) return;
        if (s.status === "pending") s.status = "error";
        save();
      });
  }
  function tick() {
    const t = state.table;
    if (!t) return;
    const phase = t.phase;
    checkTable(t);
    if (t.phase === "ended" || t.phase === "over") {
      if (phase !== t.phase) save();
      return;
    }
    if (t.phase === "invite") {
      for (const s of t.seats.slice(1))
        if (s.status === "pending" && !waiting.has(s)) ask(t, s);
      if (!t.seats.every((s) => s.status === "accepted")) return;
      t.game = openTable(
        t,
        t.room,
        t.seats.map((s) => s.id),
      );
      t.phase = "bid";
      t.due = clock() + 900;
      t.revision = t.game.revision;
      save();
    } else if (t.game.turn && clock() >= t.due) {
      try {
        move(t, t.game.turn, chooseCards(t.game, spec()));
      } catch (err) {
        console.warn("[world-table]", err.code ?? err.name);
        end(t, "出牌策略执行失败，请检查技能包");
      }
      save();
    }
  }
  return {
    dispatch,
    tick,
    snapshot,
    active,
    context,
    list: () => list().map(({ id, name }) => ({ id, name })),
  };
}
