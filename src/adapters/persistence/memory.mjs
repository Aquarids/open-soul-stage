import {
  compact,
  day,
  evidence,
  LRU,
  normalize,
  strength,
  terms,
} from "../../modules/memory/graph.mjs";
const size = (s) => Buffer.byteLength(s, "utf8");
const generic = new Set(["用户", "角色", "自己", "对方", "主人"]);
export function memoryStore(db, { settings, now = Date.now, growth }) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_state(
 owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 cursor INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
 sleeping_until INTEGER NOT NULL DEFAULT 0, sleep_cursor INTEGER NOT NULL DEFAULT 0, organized_at INTEGER NOT NULL DEFAULT 0,
 note TEXT NOT NULL DEFAULT '', quota_mib INTEGER);
 CREATE TABLE IF NOT EXISTS memory_jobs(
 owner TEXT NOT NULL REFERENCES memory_state(owner) ON DELETE CASCADE,
 boundary INTEGER NOT NULL, started INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
 retry_at INTEGER NOT NULL DEFAULT 0, offline INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,boundary));
 CREATE TABLE IF NOT EXISTS memory_cards(
 id INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL REFERENCES memory_state(owner) ON DELETE CASCADE,
 source INTEGER NOT NULL,end_source INTEGER NOT NULL,who TEXT NOT NULL,text TEXT NOT NULL,tier TEXT NOT NULL,
 first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL,accessed INTEGER NOT NULL,
 mentions INTEGER NOT NULL,days INTEGER NOT NULL,hits INTEGER NOT NULL DEFAULT 0,importance INTEGER NOT NULL,
 organized INTEGER NOT NULL,bytes INTEGER NOT NULL,UNIQUE(owner,id));
 CREATE INDEX IF NOT EXISTS memory_pending ON memory_cards(owner,organized,id);
 CREATE INDEX IF NOT EXISTS memory_time ON memory_cards(owner,tier,source);
 CREATE INDEX IF NOT EXISTS memory_recent ON memory_cards(owner,who,id);
 CREATE TABLE IF NOT EXISTS memory_links(
 owner TEXT NOT NULL,card INTEGER NOT NULL,entity TEXT NOT NULL,kind TEXT NOT NULL,
 PRIMARY KEY(owner,card,entity),FOREIGN KEY(owner,card) REFERENCES memory_cards(owner,id) ON DELETE CASCADE) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS memory_graph ON memory_links(owner,entity,card);
 CREATE TRIGGER IF NOT EXISTS memory_add AFTER INSERT ON memory_cards BEGIN
 UPDATE memory_state SET used=used+NEW.bytes WHERE owner=NEW.owner; END;
 CREATE TRIGGER IF NOT EXISTS memory_remove AFTER DELETE ON memory_cards BEGIN
 UPDATE memory_state SET used=used-OLD.bytes WHERE owner=OLD.owner; END;
 CREATE TRIGGER IF NOT EXISTS memory_resize AFTER UPDATE OF bytes ON memory_cards BEGIN
 UPDATE memory_state SET used=used+NEW.bytes-OLD.bytes WHERE owner=NEW.owner; END;`);
  const caches = new Map();
  db.function(
    "memory_strength",
    { deterministic: true },
    (
      tier,
      first_seen,
      last_seen,
      accessed,
      mentions,
      days,
      hits,
      importance,
      instant,
    ) =>
      strength(
        {
          tier,
          first_seen,
          last_seen,
          accessed,
          mentions,
          days,
          hits,
          importance,
        },
        instant,
      ),
  );
  const state = (owner) =>
    db.prepare("SELECT * FROM memory_state WHERE owner=?").get(owner);
  function ensure(owner) {
    db.prepare(
      "INSERT OR IGNORE INTO memory_state(owner) SELECT id FROM profiles WHERE id=?",
    ).run(owner);
    return state(owner);
  }
  function atomic(fn) {
    db.exec("SAVEPOINT memory_write");
    try {
      const out = fn();
      db.exec("RELEASE memory_write");
      return out;
    } catch (e) {
      db.exec("ROLLBACK TO memory_write; RELEASE memory_write");
      throw e;
    }
  }
  const limit = (owner) =>
    (state(owner)?.quota_mib ?? settings().memoryMiB ?? 1024) * 1048576;
  const remove = db.prepare("DELETE FROM memory_cards WHERE owner=? AND id=?");
  function evict(owner) {
    let used = state(owner)?.used ?? 0;
    const max = limit(owner);
    if (used <= max) return;
    const instant = now();
    const candidates =
      db.prepare(`SELECT id,bytes FROM memory_cards c WHERE owner=?
    AND NOT EXISTS (SELECT 1 FROM memory_jobs j WHERE j.owner=c.owner AND c.source<=j.boundary AND c.source>COALESCE((SELECT cursor FROM character_development WHERE owner=c.owner),0))
    ORDER BY memory_strength(tier,first_seen,last_seen,accessed,mentions,days,hits,importance,?),accessed,id`);
    for (const row of candidates.iterate(owner, instant)) {
      if (used <= max * 0.97) break;
      remove.run(owner, row.id);
      used -= row.bytes;
    }
    caches.delete(owner);
  }
  const add =
    db.prepare(`INSERT INTO memory_cards(owner,source,end_source,who,text,tier,first_seen,last_seen,accessed,mentions,days,importance,organized,bytes)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const link = db.prepare("INSERT INTO memory_links VALUES(?,?,?,?)");
  function insert(owner, r) {
    const links = new Map(terms(r.text).map((v) => [v, "term"]));
    for (const [kind, name] of r.entities ?? []) {
      const v = normalize(name);
      if (v && !generic.has(v) && v.length <= 80) links.set(v, kind);
    }
    const bytes =
      112 +
      size(r.text) +
      [...links].reduce(
        (sum, [key, type]) => sum + size(key) + size(type) + 24,
        0,
      );
    const id = add.run(
      owner,
      r.source,
      r.end_source ?? r.source,
      r.who,
      r.text,
      r.tier ?? "short",
      r.first_seen,
      r.last_seen ?? r.first_seen,
      r.accessed ?? r.first_seen,
      r.mentions ?? 1,
      r.days ?? 1,
      Number(r.importance ?? 0),
      Number(r.organized ?? 0),
      bytes,
    ).lastInsertRowid;
    for (const [entity, kind] of links) link.run(owner, id, entity, kind);
    return id;
  }
  const neighbors =
    db.prepare(`SELECT card,count(*) matches,max(kind!='term') typed FROM memory_links
 WHERE owner=? AND entity IN (SELECT value FROM json_each(?)) GROUP BY card ORDER BY typed DESC,matches DESC,card DESC LIMIT 96`);
  const reinforce = db.prepare(
    `UPDATE memory_cards SET mentions=mentions+1,days=days+(CAST(last_seen/86400000 AS INTEGER)<CAST(?/86400000 AS INTEGER)),last_seen=max(last_seen,?) WHERE owner=? AND id=?`,
  );
  const get = db.prepare("SELECT * FROM memory_cards WHERE owner=? AND id=?");
  const linksFor = db.prepare(
    "SELECT kind,entity FROM memory_links WHERE owner=? AND card=? ORDER BY kind='term' LIMIT 24",
  );
  function ingest(owner) {
    const previous = state(owner) ?? ensure(owner);
    if (!previous) return;
    const window = settings().historyLimit ?? 100;
    const rows = db
      .prepare(
        "SELECT id,role,content_type,content,created_at FROM messages WHERE profile_id=? AND id>? ORDER BY id LIMIT 512",
      )
      .all(owner, previous.cursor);
    const boundary =
      db
        .prepare(
          "SELECT id FROM messages WHERE profile_id=? AND content_type='text' ORDER BY id DESC LIMIT 1 OFFSET ?",
        )
        .get(owner, window - 1)?.id ?? 0;
    if (
      !rows.length &&
      !db
        .prepare(
          "SELECT 1 FROM memory_cards WHERE owner=? AND tier='short' AND source<? LIMIT 1",
        )
        .get(owner, boundary)
    )
      return 0;
    atomic(() => {
      for (const raw of rows) {
        const e = evidence(raw);
        if (!e) continue;
        if (e.who === "用户") {
          const tokens = terms(e.text);
          for (const hit of neighbors.all(owner, JSON.stringify(tokens))) {
            if (hit.matches < 2 && !hit.typed) {
              const prior = normalize(get.get(owner, hit.card).text);
              if (
                !tokens.includes(prior) &&
                !tokens.some((v) => v.length >= 3 && prior.includes(v))
              )
                continue;
            }
            reinforce.run(e.at, e.at, owner, hit.card);
          }
        }
        insert(owner, {
          source: e.id,
          who: e.who,
          text: e.text,
          first_seen: e.at,
          importance: e.important ? 2 : 0,
          entities: e.entities,
        });
      }
      if (rows.length)
        db.prepare("UPDATE memory_state SET cursor=? WHERE owner=?").run(
          rows.at(-1).id,
          owner,
        );
      const older = db
        .prepare(
          "SELECT id,text FROM memory_cards WHERE owner=? AND tier='short' AND source<?",
        )
        .all(owner, boundary);
      const shrink = db.prepare(
        "UPDATE memory_cards SET text=?,bytes=bytes-?,tier='long' WHERE owner=? AND id=?",
      );
      for (const r of older) {
        const short = compact(r.text);
        shrink.run(short, size(r.text) - size(short), owner, r.id);
        caches.get(owner)?.items.delete(r.id);
      }
      evict(owner);
    });
    return rows.length;
  }
  function recall(owner, query, count = 5, automatic = false) {
    const tokens = terms(query);
    if (!tokens.length && !automatic && query.trim()) {
      const word = normalize(query);
      if (word.length <= 40) tokens.push(word);
    }
    const policy =
      growth?.policy?.(owner, "memory", {
        automatic,
        terms: tokens.length,
        count,
      }) ?? {};
    count = Math.round(policy.count ?? count);
    const hits = neighbors.all(owner, JSON.stringify(tokens));
    const candidates = new Map();
    const cache = caches.get(owner) ?? new LRU();
    caches.set(owner, cache);
    const instant = now();
    const consider = (id, weight, via) => {
      const row = get.get(owner, id);
      if (!row || (automatic && row.tier === "short" && row.who !== "事件"))
        return;
      const score =
        weight +
        Math.min(5, strength(row, instant) * (policy.strength ?? 0.23)) +
        (policy.recency ?? 1) /
          (1 + Math.max(0, instant - row.last_seen) / day);
      if (score > (candidates.get(id)?.score ?? -Infinity))
        candidates.set(id, { row, score, via });
    };
    for (const h of hits) consider(h.card, 6 + 2 * h.matches + 2 * h.typed);
    const expand =
      db.prepare(`SELECT max(l.entity) entity,b.card FROM memory_links l JOIN memory_links b
 ON b.owner=l.owner AND b.entity=l.entity AND b.card!=l.card
 WHERE l.owner=? AND l.card=?
 GROUP BY b.card HAVING max(l.kind!='term') OR max(length(l.entity))>=3 OR count(*)>=2
 ORDER BY max(l.kind!='term') DESC,count(*) DESC,b.card DESC LIMIT 16`);
    for (const h of hits.slice(0, Math.round(policy.neighbors ?? 6)))
      for (const next of expand.all(owner, h.card)) {
        if (!tokens.includes(next.entity)) consider(next.card, 3, next.entity);
      }
    if (automatic) {
      for (const row of db
        .prepare(
          "SELECT id FROM memory_cards WHERE owner=? AND who='摘要' ORDER BY id DESC LIMIT 2",
        )
        .all(owner))
        consider(row.id, 2);
      if (!tokens.length)
        for (const row of db
          .prepare(
            "SELECT id FROM memory_cards WHERE owner=? AND tier='long' ORDER BY source DESC LIMIT 12",
          )
          .all(owner))
          consider(row.id, 1);
    }

    const seen = new Set(),
      result = [];
    for (const { row, via } of [...candidates.values()].sort(
      (a, b) => b.score - a.score || b.row.source - a.row.source,
    )) {
      const text = compact(row.text, 260);
      if (seen.has(text)) continue;
      seen.add(text);
      const payload = cache.get(row.id, () => ({
        text,
        entities: linksFor.all(owner, row.id).filter((l) => l.kind !== "term"),
      }));
      const entities = payload.entities;
      result.push({
        kind: row.who,
        evidence: {
          用户: "对方原话，未经独立核实",
          角色: "角色说过的话，不证明事情已完成",
          摘要: "历史摘要，可能有误",
          关系: "提取的关联，需结合来源判断",
          事件: "工作台事件记录",
        }[row.who],
        text: payload.text,
        mentions: row.mentions,
        days: row.days,
        when: new Date(row.first_seen).toISOString(),
        from: row.source,
        to: row.end_source,
        via,
        entities: entities.slice(0, 5),
      });
      db.prepare(
        "UPDATE memory_cards SET accessed=?,hits=hits+1 WHERE owner=? AND id=?",
      ).run(instant, owner, row.id);
      if (result.length >= count) break;
    }
    return result;
  }
  function finish(owner, rows, summary, facts) {
    atomic(() => {
      if (
        !state(owner) ||
        rows.some((r) => get.get(owner, r.id)?.organized !== 0)
      )
        return;
      const span = (sources) => ({
        source: Math.min(...sources.map((s) => s.source)),
        end_source: Math.max(...sources.map((s) => s.end_source)),
        first_seen: sources[0].first_seen,
        last_seen: Math.max(...sources.map((s) => s.last_seen)),
        mentions: Math.max(...sources.map((s) => s.mentions)),
        days: Math.max(...sources.map((s) => s.days)),
        tier: "long",
        organized: true,
      });
      const entities = rows.flatMap((r) =>
        linksFor
          .all(owner, r.id)
          .filter((e) => e.kind !== "term")
          .map((e) => [e.kind, e.entity]),
      );
      insert(owner, { ...span(rows), who: "摘要", text: summary, entities });
      for (const f of facts)
        insert(owner, {
          ...span(f.sources),
          text: f.text,
          who: "关系",
          entities: f.entities,
          importance: f.reported ? 1 : 2,
        });
      const update = db.prepare(
        "UPDATE memory_cards SET organized=1,tier=?,text=?,bytes=bytes-? WHERE owner=? AND id=?",
      );
      for (const row of rows) {
        const text = compact(row.text, 160);
        const lasting =
          row.importance > 0 ||
          row.mentions > 1 ||
          row.who === "事件" ||
          facts.some((f) => f.sources.some((s) => s.id === row.id));
        update.run(
          lasting ? "long" : row.tier,
          text,
          size(row.text) - size(text),
          owner,
          row.id,
        );
      }
      caches.delete(owner);
      evict(owner);
    });
  }
  return {
    atomic,
    ensure,
    state,
    limit,
    ingest,
    recall,
    finish,
    evict,
    pending: ({ owner, boundary, started }, batch) =>
      db
        .prepare(
          "SELECT * FROM memory_cards WHERE owner=? AND organized=0 AND source<=? AND first_seen<=? ORDER BY first_seen,source LIMIT ?",
        )
        .all(owner, boundary, started, batch),
    pendingCount: ({ owner, boundary, started }) =>
      db
        .prepare(
          "SELECT count(*) AS n FROM memory_cards WHERE owner=? AND organized=0 AND source<=? AND first_seen<=?",
        )
        .get(owner, boundary, started).n,
    sleep: (owner, until) =>
      db
        .prepare("UPDATE memory_state SET sleeping_until=? WHERE owner=?")
        .run(until, owner),
    workload(owner, after, at) {
      return db
        .prepare(
          `SELECT min(first_seen) AS first, count(*) events,
        coalesce(sum(length(c.text)),0) characters,
        count(*) FILTER(WHERE first_seen>? AND (who IN ('用户','角色') OR s.kind='speech')) recentSpeech,
        count(*) FILTER(WHERE who='事件' AND (s.kind IS NULL OR s.kind!='speech')) actions
        FROM memory_cards c LEFT JOIN memory_social s ON s.message_id=c.source AND s.owner=c.owner
        WHERE c.owner=? AND organized=0 AND source>? AND first_seen<=?`,
        )
        .get(at - 900000, owner, after, at);
    },
    enqueue(owner, boundary, started, offline) {
      if (boundary > 0)
        db.prepare(
          "INSERT OR IGNORE INTO memory_jobs(owner,boundary,started,offline) VALUES(?,?,?,?)",
        ).run(owner, boundary, started, Number(offline));
    },
    interrupted() {
      atomic(() => {
        db.exec(`INSERT OR IGNORE INTO memory_jobs(owner,boundary,started)
          SELECT m.owner,m.sleep_cursor,coalesce(nullif(r.start,0),m.sleeping_until)
          FROM memory_state m LEFT JOIN last_rest r ON m.owner=r.owner WHERE m.sleep_cursor>0;
          UPDATE memory_state SET sleep_cursor=0 WHERE sleep_cursor>0`);
      });
      return db.prepare("SELECT DISTINCT owner FROM memory_jobs").all();
    },
    next: (owner) =>
      db
        .prepare(
          "SELECT *, count(*) OVER () AS remaining FROM memory_jobs WHERE owner=? ORDER BY started,boundary LIMIT 1",
        )
        .get(owner),
    defer({ owner, boundary }, retryAt) {
      db.prepare(
        "UPDATE memory_jobs SET attempts=attempts+1,retry_at=? WHERE owner=? AND boundary=?",
      ).run(retryAt, owner, boundary);
    },
    complete({ owner, boundary, started }, note, commitReflection) {
      atomic(() => {
        commitReflection?.();
        db.prepare("DELETE FROM memory_jobs WHERE owner=? AND boundary=?").run(
          owner,
          boundary,
        );
        db.prepare(
          "UPDATE memory_state SET organized_at=?,note=? WHERE owner=?",
        ).run(started, note, owner);
        evict(owner);
      });
    },
    quota(owner, value) {
      atomic(() => {
        db.prepare("UPDATE memory_state SET quota_mib=? WHERE owner=?").run(
          value,
          owner,
        );
        evict(owner);
      });
    },
    stats(owner) {
      return db
        .prepare(
          "SELECT count(*) total,coalesce(sum(tier='short'),0) short,coalesce(sum(tier='long'),0) long,coalesce(sum(organized=0),0) pending FROM memory_cards WHERE owner=?",
        )
        .get(owner);
    },
    clear(owner) {
      caches.delete(owner);
    },
    recent(owner) {
      return db
        .prepare(
          "SELECT who,text,source,end_source,first_seen,mentions,days FROM memory_cards WHERE owner=? AND who IN ('摘要','关系') ORDER BY id DESC LIMIT 12",
        )
        .all(owner);
    },
  };
}
