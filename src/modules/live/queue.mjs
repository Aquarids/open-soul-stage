import { randomUUID } from "node:crypto";
import { clean } from "./adapter.mjs";

export function audienceFor(text, hosts) {
  const mentions = [
    ...text.normalize("NFKC").matchAll(/@([^\s，。！？、：,:;!?@]+)/gu),
  ];
  if (!mentions.length) return hosts;
  const mentionsOf = new Set();
  for (const [, word] of mentions) {
    const matches = hosts
      .flatMap((h) =>
        [...new Set([h.name, h.nickname])]
          .filter(Boolean)
          .map((n) => ({ id: h.id, name: n.normalize("NFKC") })),
      )
      .filter(
        (x) =>
          word === x.name ||
          (word.startsWith(x.name) &&
            /^[\p{Script=Han}]/u.test(word.slice(x.name.length))),
      )
      .sort((a, b) => b.name.length - a.name.length);
    if (
      !matches.length ||
      (matches[0].name.length === matches[1]?.name.length &&
        matches[0].id !== matches[1].id)
    )
      return [];
    mentionsOf.add(matches[0].id);
  }
  return hosts.filter((h) => mentionsOf.has(h.id));
}
export function liveQueue({
  seconds = 5,
  halfLife = 30,
  clock = Date.now,
  random = Math.random,
  policy = () => ({}),
} = {}) {
  let windowMs = seconds * 1000,
    decay = halfLife * 60000;
  let boundary = clock() + windowMs;
  const chats = new Map(),
    priority = [],
    hostMessages = [],
    feed = [],
    support = new Map(),
    seen = new Map(),
    recent = new Map();
  const priorityOrder = (a, b) =>
    Number(b.type === "sc") - Number(a.type === "sc") ||
    b.value - a.value ||
    a.at - b.at;
  const stats = {
    received: 0,
    duplicate: 0,
    expired: 0,
    merged: 0,
    unknown: 0,
    overflow: 0,
    withdrawn: 0,
    chosen: 0,
  };
  function remember(map, key, value, limit) {
    map.delete(key);
    map.set(key, value);
    if (map.size > limit) map.delete(map.keys().next().value);
  }
  function weight(id, now) {
    const s = support.get(id);
    return s ? s.value * 2 ** (-(now - s.at) / decay) : 0;
  }
  function withdraw(ids) {
    for (const id of ids) {
      const i = priority.findIndex((e) => e.type === "sc" && e.scId === id);
      if (i !== -1) priority.splice(i, 1);
      const j = feed.findIndex((e) => e.type === "sc" && e.scId === id);
      if (j !== -1) feed.splice(j, 1);
      stats.withdrawn++;
    }
  }
  function add(event, hosts) {
    const now = clock();
    if (event.type === "delete") {
      withdraw(event.ids);
      return;
    }
    const targets = audienceFor(event.text, hosts);
    if (event.type === "host") {
      if (!targets.length) throw Error("没有匹配的参播角色，请检查 @名字。");
      if (hostMessages.length >= 10)
        throw Error("还有 10 条主播发言在排队，请稍后再发。");
    }
    stats.received++;
    const key =
      event.type + ":" + (event.scId || event.eventId || randomUUID());
    if (seen.has(key)) {
      stats.duplicate++;
      return;
    }
    remember(seen, key, now, 10000);
    feed.push({ ...publicEvent(event), n: stats.received, scId: event.scId });
    if (feed.length > 10) feed.shift();
    if (!targets.length) {
      stats.unknown++;
      return;
    }
    const e = {
      ...event,
      at: now,
      targets: targets.map((h) => h.id),
      directed: /[@＠]/.test(event.text),
    };
    if (e.type === "host") {
      hostMessages.push(e);
      return e;
    }
    if (e.type === "gift" && e.value > 0) {
      remember(
        support,
        e.uid,
        { value: weight(e.uid, now) + e.value, at: now },
        5000,
      );
    }
    if (e.type === "chat") {
      if (chats.has(e.uid)) stats.expired++;
      if (!chats.has(e.uid) && chats.size >= 4096) {
        stats.overflow++;
        return;
      }
      chats.set(e.uid, e);
    } else {
      if (e.type === "gift") {
        const prior = priority.findLast(
          (r) =>
            r.type === "gift" &&
            r.uid === e.uid &&
            r.gift === e.gift &&
            now - r.at < 1500,
        );
        if (prior) {
          prior.quantity += e.quantity;
          prior.value += e.value;
          priority.sort(priorityOrder);
          stats.merged++;
          return prior;
        }
      }
      priority.push(e);
      priority.sort(priorityOrder);
      if (priority.length > 256) {
        priority.pop();
        stats.overflow++;
      }
    }
    return e;
  }
  function take(busy = false) {
    const now = clock();
    let selected;
    if (
      !busy &&
      priority.length &&
      (priority[0].type === "sc" || now - priority[0].at >= 1200)
    )
      selected = priority.shift();
    else if (!busy && !priority.length && hostMessages.length)
      selected = hostMessages.shift();
    if (now >= boundary) {
      if (
        !busy &&
        !selected &&
        !priority.length &&
        chats.size &&
        now < boundary + windowMs
      ) {
        const rules =
          policy({
            viewers: chats.size,
            paid: [...chats.keys()].filter((id) => weight(id, now) >= 0.01)
              .length,
            windowSeconds: seconds,
            recentTurns: recent.size,
          }) ?? {};
        let best = -Infinity;
        for (const e of chats.values()) {
          const credit = weight(e.uid, now);
          const boosted = credit >= 0.01;
          const tier = boosted ? 2 : e.directed ? 1 : 0;
          const repeat = now - (recent.get(e.uid) ?? -Infinity) < 30000;
          const score =
            tier * 100 +
            (boosted ? Math.log1p(credit) * (rules.giftWeight ?? 1) : 0) +
            (repeat ? -(rules.repeatPenalty ?? 0.8) : 0) +
            random() +
            (rules.freshness ?? 0.25) * (1 - (now - e.at) / windowMs);
          if (score > best) {
            best = score;
            selected = { ...e, boost: Math.round(credit * 100) / 100 };
          }
        }
      }
      stats.expired += chats.size - (selected?.type === "chat" ? 1 : 0);
      chats.clear();
      boundary += windowMs * (1 + Math.floor((now - boundary) / windowMs));
    }
    if (selected) {
      stats.chosen++;
      if (selected.type !== "host") remember(recent, selected.uid, now, 512);
    }
    return selected;
  }
  return {
    add,
    take,
    pending: () =>
      chats.size > 0 || priority.length > 0 || hostMessages.length > 0,
    setAudience(timing) {
      if (timing) {
        seconds = timing.seconds;
        windowMs = seconds * 1000;
        decay = timing.halfLife * 60000;
      }
      boundary = clock() + windowMs;
      for (const map of [chats, support, seen, recent]) map.clear();
      priority.length = 0;
      for (let i = feed.length - 1; i >= 0; i--)
        if (feed[i].type !== "host") feed.splice(i, 1);
    },
    stats,
    withdraw,
    view: () => ({
      feed: feed.map(({ scId, ...message }) => message),
      chats: chats.size,
      hostPending: hostMessages.length,
      urgent: priority.length,
      remaining: Math.max(0, boundary - clock()),
      stats: { ...stats },
    }),
  };
}
export function publicEvent(e) {
  return {
    type: e.type,
    name: clean(e.name, 32),
    text: e.text,
    gift: e.gift,
    quantity: e.quantity,
    value: e.value,
    boost: e.boost,
    directed: e.directed,
  };
}
