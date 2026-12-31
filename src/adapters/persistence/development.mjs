import { compact } from "../../modules/memory/graph.mjs";
import {
  disposition,
  evolve,
  reflect,
} from "../../modules/memory/reflection.mjs";
export function developmentStore(store, now) {
  const { db } = store;
  db.exec(`CREATE TABLE IF NOT EXISTS character_development(
 owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,cursor INTEGER NOT NULL,body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS memory_social(
 owner TEXT REFERENCES profiles(id) ON DELETE CASCADE,message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
 actor TEXT NOT NULL,name TEXT NOT NULL,recipient TEXT,kind TEXT,channel TEXT);
 CREATE INDEX IF NOT EXISTS memory_social_owner ON memory_social(owner,message_id);
 CREATE INDEX IF NOT EXISTS memory_experiences ON memory_cards(owner,source)`);
  const get = db.prepare(
    "SELECT cursor,body FROM character_development WHERE owner=?",
  );
  const put = db.prepare(
    "INSERT INTO character_development VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET cursor=excluded.cursor,body=excluded.body WHERE cursor<excluded.cursor",
  );
  const contact = db.prepare("INSERT INTO memory_social VALUES(?,?,?,?,?,?,?)");
  const fresh = db.prepare(`WITH ranked AS (
 SELECT c.source,c.who,c.text,c.first_seen,s.actor,s.name,s.recipient,s.kind,s.channel,
 row_number() OVER(PARTITION BY COALESCE(s.actor,c.who) ORDER BY c.first_seen DESC,c.source DESC) AS recency
 FROM memory_cards c LEFT JOIN memory_social s ON s.owner=c.owner AND s.message_id=c.source
 WHERE c.owner=? AND (c.source>? OR c.first_seen>?) AND c.source<=? AND c.first_seen<=? AND c.who IN ('用户','角色','事件'))
 SELECT * FROM ranked ORDER BY recency<=4 DESC,first_seen DESC,source DESC LIMIT 64`);
  const digests = db.prepare(
    "SELECT text FROM memory_cards WHERE owner=? AND (end_source>? OR first_seen>?) AND end_source<=? AND first_seen<=? AND who='摘要' ORDER BY first_seen DESC,source DESC LIMIT 6",
  );
  function read(id) {
    const row = get.get(id);
    return row
      ? { cursor: row.cursor, state: JSON.parse(row.body) }
      : {
          cursor: 0,
          state: { traits: [], relationships: [], reflections: [] },
        };
  }
  function events(range) {
    const [id] = range;
    return fresh
      .all(...range)
      .sort((a, b) => a.first_seen - b.first_seen || a.source - b.source)
      .map((r, i) => {
        const actor =
          r.actor === id || r.who === "角色"
            ? "self"
            : r.who === "用户"
              ? "user"
              : (r.actor ??
                (r.text.startsWith("共享世界 · ") ? "unknown" : "event"));
        const name =
          actor === "user"
            ? "用户"
            : actor === "self"
              ? undefined
              : (r.name ?? undefined);
        return {
          id: i + 1,
          actor,
          name,
          to: r.recipient === id ? "self" : r.recipient,
          kind: r.kind ?? r.who,
          channel: r.channel,
          time: new Date(r.first_seen).toISOString(),
          text: compact(r.text, 200),
        };
      });
  }
  return {
    status: (id) => read(id).state,
    outlook(id, peers = [], topic = "") {
      const { state } = read(id);
      if (peers === null)
        peers = state.relationships
          .filter((r, i) => i < 4 || topic.includes(r.name))
          .map((r) => r.target);
      return disposition(state, peers);
    },
    experience(id, text, event) {
      const row = store.append(
        id,
        "tool",
        text,
        event?.offline ? event.at : now(),
        "experience",
      );
      if (event)
        contact.run(
          id,
          row.id,
          event.actor,
          event.name,
          event.to ?? null,
          event.kind,
          event.channel ?? null,
        );
      return row.id;
    },
    async reflect(id, through, client, signal, at) {
      const { cursor, state } = read(id);
      if (cursor >= through) return;
      const last = db
        .prepare("SELECT organized_at FROM memory_state WHERE owner=?")
        .get(id).organized_at;
      const range = [id, cursor, last, through, at];
      const episodes = events(range);
      if (!episodes.length) return;
      const result = await reflect(
        client,
        JSON.parse(store.read(id)),
        state,
        episodes,
        digests
          .all(...range)
          .reverse()
          .map((row) => row.text),
        signal,
      );
      signal.throwIfAborted();
      const next = evolve(state, result, episodes, at);
      return () => put.run(id, through, JSON.stringify(next));
    },
  };
}
