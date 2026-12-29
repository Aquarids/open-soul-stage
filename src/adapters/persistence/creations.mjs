import { randomUUID } from "node:crypto";
export function currentLook(db, owner) {
  return (
    db
      .prepare(
        `
    SELECT w.selected AS id,coalesce(c.name,json_extract(d.manifest,'$.adjustment.name')) AS name,
      coalesce(c.entry,m.entry) AS entry, json_extract(d.manifest,'$.adjustment.suit') AS suit
    FROM wardrobe w JOIN avatar_models m ON m.profile=w.owner
    LEFT JOIN creations c ON c.id=w.selected AND c.owner=w.owner AND c.base=m.version AND c.kind='outfit' AND c.status='ready'
    LEFT JOIN dressing_sets d ON d.owner=w.owner AND d.base=m.version AND d.binding=w.selected
    WHERE w.owner=? AND (c.id IS NOT NULL OR json_extract(d.manifest,'$.adjustment.suit') IS NOT NULL)
  `,
      )
      .get(owner) ?? null
  );
}
export function creationStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS creations(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,name TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,phase TEXT NOT NULL,
 review TEXT,clip TEXT,entry TEXT,reference BLOB,preview BLOB,base TEXT NOT NULL,created INTEGER NOT NULL,
 UNIQUE(owner,kind,name,base));
 CREATE INDEX IF NOT EXISTS creations_status ON creations(owner,base,status);
 CREATE TABLE IF NOT EXISTS creation_files(
 id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE,path TEXT NOT NULL,data BLOB NOT NULL,PRIMARY KEY(id,path));
 CREATE TABLE IF NOT EXISTS outfit_plan(
 id TEXT PRIMARY KEY REFERENCES creations(id) ON DELETE CASCADE,
 source_id TEXT REFERENCES creations(id) ON DELETE SET NULL, partial INTEGER NOT NULL, prepare_only INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS garment_jobs(
 id TEXT PRIMARY KEY REFERENCES creations(id) ON DELETE CASCADE,slots TEXT NOT NULL,sheet BLOB);
 CREATE TABLE IF NOT EXISTS wardrobe_events(
 id TEXT PRIMARY KEY REFERENCES creations(id) ON DELETE CASCADE,created INTEGER NOT NULL,lease INTEGER NOT NULL DEFAULT 0);
 CREATE TRIGGER IF NOT EXISTS outfit_complete AFTER UPDATE OF status ON creations
 WHEN NEW.kind='outfit' AND NEW.status IN ('ready','failed') AND OLD.status='working'
 BEGIN INSERT OR REPLACE INTO wardrobe_events(id,created,lease) VALUES(NEW.id,unixepoch()*1000,0); END;
 CREATE TABLE IF NOT EXISTS wardrobe(
 owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,selected TEXT,desired TEXT);`);
  const columns =
    "id,owner,kind,name,description,status,phase,review,entry,base,created,reference IS NOT NULL AS hasReference,preview IS NOT NULL AS hasPreview";
  const get = (owner, id) =>
    db
      .prepare("SELECT " + columns + " FROM creations WHERE owner=? AND id=?")
      .get(owner, id);
  const version = (owner) =>
    db.prepare("SELECT version FROM avatar_models WHERE profile=?").get(owner)
      ?.version ?? null;
  const select = (owner, id) =>
    db
      .prepare(
        "INSERT INTO wardrobe(owner,selected,desired) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET selected=excluded.selected,desired=excluded.desired",
      )
      .run(owner, id, id);
  function current(owner) {
    return currentLook(db, owner);
  }
  function discardFittings(owner, keep) {
    const unused = db
      .prepare(
        `
      SELECT d.binding FROM dressing_sets d LEFT JOIN wardrobe w ON w.owner=d.owner
      WHERE d.owner=? AND json_extract(d.manifest,'$.adjustment.suit') IS NOT NULL
        AND d.binding IS NOT w.selected AND d.binding IS NOT w.desired
    `,
      )
      .all(owner);
    for (const { binding } of unused)
      if (binding !== keep)
        for (const table of ["stage_plates", "dressing_cache", "dressing_sets"])
          db.prepare(
            "DELETE FROM " + table + " WHERE owner=? AND binding=?",
          ).run(owner, binding);
  }
  function list(owner) {
    return db
      .prepare(
        "SELECT " +
          columns +
          " FROM creations WHERE owner=? AND base=? AND status<>'archived' ORDER BY created DESC",
      )
      .all(owner, version(owner));
  }
  function request(
    owner,
    kind,
    name,
    description,
    prepareOnly = false,
    partial = false,
    slots = [],
    id = randomUUID(),
  ) {
    const base = version(owner);
    if (!base) throw Error("请先完成角色建模。");
    const existing = db
      .prepare(
        "SELECT id FROM creations WHERE owner=? AND base=? AND kind=? AND name=?",
      )
      .get(owner, base, kind, name);
    if (existing) {
      const row = get(owner, existing.id);
      if (
        kind === "outfit" &&
        !prepareOnly &&
        ["working", "queued"].includes(row.status)
      ) {
        db.prepare("UPDATE wardrobe SET desired=? WHERE owner=?").run(
          row.id,
          owner,
        );
        db.prepare("UPDATE outfit_plan SET prepare_only=0 WHERE id=?").run(
          row.id,
        );
      }
      return row;
    }
    const n = db
      .prepare(
        "SELECT count(*) AS n FROM creations WHERE owner=? AND status IN ('queued','working')",
      )
      .get(owner).n;
    if (n >= 4) throw Error("制作队列已满。");

    db.prepare(
      "INSERT INTO creations(id,owner,kind,name,description,status,phase,base,created) VALUES(?,?,?,?,?,'queued','等待制作',?,?)",
    ).run(id, owner, kind, name, description, base, Date.now());
    if (kind === "outfit") {
      db.prepare("INSERT INTO garment_jobs(id,slots) VALUES(?,?)").run(
        id,
        JSON.stringify(slots),
      );
      const worn = current(owner);
      const source = worn?.suit ?? worn?.id;
      db.prepare("INSERT INTO outfit_plan VALUES(?,?,?,?)").run(
        id,
        source === base ? null : (source ?? null),
        +partial,
        +prepareOnly,
      );
      db.prepare("INSERT OR IGNORE INTO wardrobe(owner) VALUES(?)").run(owner);
    }
    if (kind === "outfit" && !prepareOnly)
      db.prepare(
        "INSERT INTO wardrobe(owner,desired) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET desired=excluded.desired",
      ).run(owner, id);
    return get(owner, id);
  }
  function publish(job, result) {
    if (
      !result.review ||
      !result.preview ||
      !(job.kind === "outfit" ? result.model : result.clip)
    )
      throw Error("候选素材未通过检视。");
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        version(job.owner) !== job.base ||
        get(job.owner, job.id)?.status !== "working"
      )
        throw Error("模型已变更。");
      const entry = result.model?.entry ?? null;
      db.prepare(
        "UPDATE creations SET status='ready',phase='已收录',review=?,clip=?,entry=?,preview=? WHERE id=?",
      ).run(
        result.review,
        result.clip ? JSON.stringify(result.clip) : null,
        entry,
        result.preview,
        job.id,
      );
      result.install?.();
      if (job.phase === "等待复检" || job.phase === "草稿返修")
        db.prepare("DELETE FROM wardrobe_events WHERE id=?").run(job.id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return {
    get,
    version,
    request,
    current,
    discardFittings,
    fitting(owner) {
      return db
        .prepare(
          `
        SELECT binding AS id,json_extract(manifest,'$.adjustment.name') AS name
        FROM dressing_sets WHERE owner=? AND base=? AND json_extract(manifest,'$.adjustment.suit') IS NOT NULL
        ORDER BY rowid DESC LIMIT 1
      `,
        )
        .get(owner, version(owner));
    },
    garment(id) {
      const row = db
        .prepare("SELECT slots FROM garment_jobs WHERE id=?")
        .get(id);
      return { slots: row ? JSON.parse(row.slots) : [] };
    },
    retryAfter(owner) {
      const lease = db
        .prepare(
          "SELECT min(e.lease) AS expiry FROM wardrobe_events e JOIN creations c USING(id) WHERE c.owner=? AND c.base=?",
        )
        .get(owner, version(owner)).expiry;
      return lease ? Math.max(2000, lease - Date.now() + 100) : null;
    },
    pending(owner) {
      return db
        .prepare(
          `SELECT c.id,c.status,c.phase,c.name,p.prepare_only AS prepareOnly,
        (w.desired=c.id) AS wanted FROM wardrobe_events e JOIN creations c ON c.id=e.id
        JOIN outfit_plan p ON p.id=c.id LEFT JOIN wardrobe w ON w.owner=c.owner
        WHERE c.owner=? AND c.base=? AND e.lease<=? AND c.status IN ('ready','failed') ORDER BY e.created,c.created LIMIT 1`,
        )
        .get(owner, version(owner), Date.now());
    },
    claim(owner, id) {
      const item = this.pending(owner);
      if (!item || item.id !== id) return null;
      return db
        .prepare("UPDATE wardrobe_events SET lease=? WHERE id=? AND lease<=?")
        .run(Date.now() + 120000, id, Date.now()).changes
        ? item
        : null;
    },
    ack(owner, id) {
      if (get(owner, id))
        db.prepare("DELETE FROM wardrobe_events WHERE id=?").run(id);
    },
    want(owner, id) {
      db.prepare(
        "INSERT INTO wardrobe(owner,desired) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET desired=excluded.desired",
      ).run(owner, id);
      discardFittings(owner);
    },
    desired(owner) {
      return (
        db.prepare("SELECT desired FROM wardrobe WHERE owner=?").get(owner)
          ?.desired ?? null
      );
    },
    plan(id) {
      return db.prepare("SELECT * FROM outfit_plan WHERE id=?").get(id);
    },
    list,
    publish,
    interrupted() {
      db.prepare(
        "UPDATE creations SET status='queued',phase='恢复中断制作',review=phase WHERE status='working'",
      ).run();
    },
    queued() {
      return db
        .prepare(
          "SELECT " +
            columns +
            " FROM creations WHERE status='queued' ORDER BY created LIMIT 1",
        )
        .get();
    },
    phase(id, text) {
      return (
        db
          .prepare(
            "UPDATE creations SET status='working',phase=? WHERE id=? AND status IN ('queued','working')",
          )
          .run(text, id).changes === 1
      );
    },
    candidate(id, clip, preview) {
      db.prepare(
        "UPDATE creations SET clip=?,preview=? WHERE id=? AND status='working'",
      ).run(clip ? JSON.stringify(clip) : null, preview ?? null, id);
    },
    fail(id, message) {
      db.prepare(
        "UPDATE creations SET status='failed',phase=? WHERE id=? AND status='working'",
      ).run(message, id);
    },
    retry(owner, id, mode = false, advice = "") {
      const recheck = mode === "recheck" || mode === "repair";
      if (
        recheck &&
        !db
          .prepare(
            "SELECT 1 FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer IN ('inner','outer')",
          )
          .get(owner, version(owner), id)
      )
        return false;
      const updated = db
        .prepare(
          "UPDATE creations SET review=phase,status='queued',phase='等待重试' WHERE owner=? AND id=? AND base=? AND status='failed'",
        )
        .run(owner, id, version(owner));
      if (
        updated.changes &&
        !mode &&
        typeof advice === "string" &&
        advice.trim()
      ) {
        const previous = get(owner, id);
        if (previous.kind === "outfit") {
          const brief = advice.trim().slice(0, 400);
          if (previous.description !== brief) {
            const goal = previous.description.split("\n本轮修改：")[0];
            db.prepare("UPDATE creations SET description=? WHERE id=?").run(
              goal + "\n本轮修改：" + brief,
              id,
            );
          }
        }
      }
      if (updated.changes && recheck) {
        db.prepare("UPDATE creations SET phase=? WHERE id=?").run(
          mode === "repair" ? "草稿返修" : "等待复检",
          id,
        );
        db.prepare("UPDATE outfit_plan SET prepare_only=1 WHERE id=?").run(id);
        db.prepare(
          "UPDATE wardrobe SET desired=selected WHERE owner=? AND desired=?",
        ).run(owner, id);
      }
      if (updated.changes)
        db.prepare("DELETE FROM wardrobe_events WHERE id=?").run(id);
      if (
        updated.changes &&
        get(owner, id).kind === "outfit" &&
        !db.prepare("SELECT prepare_only FROM outfit_plan WHERE id=?").get(id)
          ?.prepare_only
      )
        db.prepare("UPDATE wardrobe SET desired=? WHERE owner=?").run(
          id,
          owner,
        );
      return !!updated.changes;
    },
    wear(owner, id) {
      const row = get(owner, id);
      const fitting =
        id &&
        !row &&
        this.desired(owner) === id &&
        db
          .prepare(
            "SELECT 1 FROM dressing_sets WHERE owner=? AND base=? AND binding=? AND json_extract(manifest,'$.adjustment.suit') IS NOT NULL",
          )
          .get(owner, version(owner), id);
      if (
        id &&
        !fitting &&
        (row?.status !== "ready" ||
          row.kind !== "outfit" ||
          row.base !== version(owner))
      )
        throw Error("这套衣服还不能穿。");
      select(owner, id || null);
      discardFittings(owner);
      if (id) this.ack(owner, id);
    },
    reference(id, bytes) {
      db.prepare(
        "UPDATE creations SET reference=? WHERE id=? AND status='working'",
      ).run(bytes, id);
    },
    clip(owner, id) {
      const row = db
        .prepare(
          "SELECT clip FROM creations WHERE owner=? AND id=? AND base=? AND status='ready'",
        )
        .get(owner, id, version(owner));
      return row?.clip ? JSON.parse(row.clip) : null;
    },
    image(owner, id, key) {
      if (!["preview", "reference"].includes(key)) return;
      return db
        .prepare(
          "SELECT " +
            key +
            " AS bytes FROM creations WHERE owner=? AND id=? AND base=?",
        )
        .get(owner, id, version(owner))?.bytes;
    },
    file(owner, id, path) {
      const local = db
        .prepare(
          "SELECT data FROM creation_files JOIN creations USING(id) WHERE owner=? AND id=? AND path=? AND base=? AND status='ready'",
        )
        .get(owner, id, path, version(owner))?.data;
      if (local) return local;
      const row = get(owner, id);
      if (
        row?.kind !== "outfit" ||
        row.status !== "ready" ||
        row.base !== version(owner) ||
        !db
          .prepare(
            "SELECT 1 FROM creation_files WHERE id=? AND path='layers/manifest.json'",
          )
          .get(id)
      )
        return;
      return db
        .prepare("SELECT data FROM avatar_files WHERE profile=? AND path=?")
        .get(owner, path)?.data;
    },
  };
}
