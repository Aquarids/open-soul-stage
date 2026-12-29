import { randomInt, randomUUID } from "node:crypto";
import { runCode } from "../growth/javascript.mjs";
const requirePlay = (ok, message) => {
  if (!ok) throw Error(message);
};
const rank = (c) => (c >= 52 ? c - 39 : Math.floor(c / 4));
const ordered = (cards) => [...cards].sort((a, b) => b - a);
export function combinations(hand, lead) {
  const piles = Array.from({ length: 15 }, () => []);
  for (const c of hand) piles[rank(c)].push(c);
  const groups = piles.map((_, i) => i).filter((i) => piles[i].length);
  const all = [];
  function add(kind, high, cards, power = 0) {
    if (
      lead &&
      !(
        power > lead.power ||
        (kind === lead.kind &&
          cards.length === lead.cards.length &&
          high > lead.high)
      )
    )
      return;
    all.push({ kind, high, cards: ordered(cards), power });
  }
  function wings(kind, body, main, n, each) {
    const rest = groups.filter(
      (i) => !main.includes(i) && piles[i].length >= each,
    );
    const take = (start, left, selected) => {
      if (!left) return add(kind, main.at(-1), body.concat(selected));
      for (let j = start; j < rest.length; j++) {
        const pile = piles[rest[j]];
        for (let k = 1; k <= Math.min(left, each === 2 ? 1 : pile.length); k++)
          take(j + 1, left - k, selected.concat(pile.slice(0, k * each)));
      }
    };
    take(0, n, []);
  }
  if (hand.includes(52) && hand.includes(53)) add("王炸", 14, [52, 53], 2);
  for (const i of groups) {
    const p = piles[i];
    add("单张", i, p.slice(0, 1));
    if (p.length >= 2) add("对子", i, p.slice(0, 2));
    if (p.length >= 3) {
      const body = p.slice(0, 3);
      add("三张", i, body);
      wings("三带一", body, [i], 1, 1);
      wings("三带二", body, [i], 1, 2);
    }
    if (p.length === 4) {
      add("炸弹", i, p, 1);
      wings("四带二", p, [i], 2, 1);
      wings("四带两对", p, [i], 2, 2);
    }
    for (let each = 1; each <= 3; each++) {
      const body = [],
        main = [];
      for (let j = i; j < 12 && piles[j].length >= each; j++) {
        body.push(...piles[j].slice(0, each));
        main.push(j);
        if (main.length < [0, 5, 3, 2][each]) continue;
        add(["", "顺子", "连对", "飞机"][each], j, body);
        if (each === 3) {
          if (main.length * 4 <= hand.length)
            wings("飞机带单", body, main, main.length, 1);
          if (main.length * 5 <= hand.length)
            wings("飞机带对", body, main, main.length, 2);
        }
      }
    }
  }
  return all.sort(
    (a, b) =>
      a.power - b.power || b.cards.length - a.cards.length || a.high - b.high,
  );
}
function deal(g) {
  const deck = Array.from({ length: 54 }, (_, i) => i);
  for (let i = 53; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  Object.assign(g, {
    phase: "bid",
    turn: g.first,
    bids: [null, null, null],
    hands: [0, 1, 2].map((i) => ordered(deck.slice(i * 17, i * 17 + 17))),
    bottom: deck.slice(51),
    bid: 0,
    landlord: null,
    last: null,
    passes: 0,
    multiplier: 1,
    actions: [null, null, null],
    counts: [0, 0, 0],
  });
}
export function openTable(skill, room, seats) {
  requirePlay(
    seats.length === 3 && new Set(seats).size === 3 && seats[0] === "user",
    "请选择两名不同的同场居民",
  );
  const g = {
    id: skill.id,
    room,
    seats,
    first: randomInt(3),
    revision: randomUUID(),
  };
  deal(g);
  return g;
}
export function play(g, seat, move) {
  requirePlay(g.phase !== "over" && seat === g.turn, "还没轮到你");
  const next = (seat + 1) % 3;
  if (g.phase === "bid") {
    const n = move.bid;
    requirePlay(
      Number.isInteger(n) && (n === 0 || (n > g.bid && n <= 3)),
      "请选择有效叫分",
    );
    g.bids[seat] = n;
    g.actions[seat] = { kind: n ? n + " 分" : "不叫", cards: [] };
    if (n) {
      g.bid = n;
      g.landlord = seat;
    }
    g.turn = next;
    if (n === 3 || !g.bids.includes(null)) {
      if (!g.bid) {
        g.first = (g.first + 1) % 3;
        deal(g);
      } else {
        g.phase = "play";
        g.turn = g.landlord;
        g.hands[g.turn] = ordered([...g.hands[g.turn], ...g.bottom]);
        g.actions = [null, null, null];
      }
    }
  } else if (move.pass === true) {
    requirePlay(g.last, "首出不能过牌");
    g.actions[seat] = { kind: "不出", cards: [] };
    if (++g.passes === 2) {
      g.last = null;
      g.passes = 0;
    }
    g.turn = next;
  } else {
    const cards = move.cards,
      hand = g.hands[seat];
    requirePlay(
      Array.isArray(cards) &&
        cards.length > 0 &&
        cards.length <= hand.length &&
        new Set(cards).size === cards.length &&
        cards.every((c) => hand.includes(c)),
      "请选择手里的牌",
    );
    const choice = combinations(cards, g.last).find(
      (c) => c.cards.length === cards.length,
    );
    requirePlay(choice, "牌型不合法或没有压过上家");
    g.last = { ...choice, seat };
    g.actions[seat] = choice;
    g.passes = 0;
    g.counts[seat]++;
    if (choice.power) g.multiplier *= 2;
    g.hands[seat] = hand.filter((c) => !cards.includes(c));
    g.turn = next;
    if (!g.hands[seat].length) {
      g.phase = "over";
      g.winner = seat;
      g.turn = seat;
      g.spring =
        seat === g.landlord
          ? g.counts.every((n, i) => i === seat || !n)
          : g.counts[g.landlord] === 1;
      if (g.spring) g.multiplier *= 2;
    }
  }
  g.revision = randomUUID();
}
export function tableView(g, seat = 0) {
  const { hands, bottom, ...publicState } = g;
  return {
    ...publicState,
    hand: hands[seat],
    remaining: hands.map((h) => h.length),
    bottom: g.phase === "bid" ? [] : bottom,
  };
}
export function chooseCards(g, spec) {
  const seat = g.turn;
  const view = tableView(g, seat);
  const options =
    g.phase === "play" ? combinations(view.hand, g.last).slice(0, 160) : [];
  const input = { ...view, seat, options };
  const answer = runCode("extension", spec.analyze, input);
  if (g.phase === "bid") return { bid: answer.bid };
  if (answer.pass && g.last) return { pass: true };
  return { cards: options[answer.index]?.cards };
}
export function landlordSpec(input) {
  const { layout, scope, asset, analyze, theme, keywords, usage } = input;
  requirePlay(
    scope === "world" && input.worlds?.length === 1 && input.worlds[0] === "3d",
    "斗地主只支持多人世界",
  );
  if (input.entry === "asset") {
    requirePlay(
      theme &&
        ["felt", "rail", "gold", "paper", "ink", "red"].every((k) =>
          /^#[0-9a-f]{6}$/i.test(theme[k]),
        ) &&
        [
          ["suits", 4],
          ["ranks", 15],
        ].every(
          ([k, n]) =>
            Array.isArray(theme[k]) &&
            theme[k].length === n &&
            theme[k].every((s) => typeof s === "string" && s.length <= 4),
        ) &&
        typeof theme.badge === "string" &&
        theme.badge.length <= 6,
      "牌桌素材格式有误",
    );
    return { layout, scope, theme };
  }
  requirePlay(
    typeof asset === "string" &&
      Object.hasOwn(input.requires ?? {}, asset) &&
      typeof analyze === "string" &&
      analyze.length <= 6000 &&
      Array.isArray(keywords) &&
      typeof usage === "string",
    "牌局缺少素材或策略",
  );
  const trial = openTable(input, "trial", ["user", "a", "b"]);
  const spec = { layout, scope, asset, analyze, keywords, usage };
  play(trial, trial.turn, chooseCards(trial, spec));
  return spec;
}
