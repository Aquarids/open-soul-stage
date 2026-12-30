import { localImpression } from "../../modules/behavior/familiarity.mjs";
import { perceive } from "../../modules/behavior/affect.mjs";
import { openSchema } from "./schema.mjs";
import { relationship } from "../../modules/behavior/relationship.mjs";
import { DatabaseSync } from "node:sqlite";

export function openProfiles(file, clock = Date.now) {
  const db = new DatabaseSync(file);
  openSchema(db);
  db.exec(`
 CREATE TABLE IF NOT EXISTS profiles(
   id TEXT PRIMARY KEY,created INTEGER NOT NULL,document TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS character_bond(
 profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 score INTEGER NOT NULL CHECK(score BETWEEN -100 AND 100), last_input INTEGER NOT NULL DEFAULT 0,
 delta INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS character_affect(
   profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
   state TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS character_voices(
   profile_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
   token TEXT NOT NULL, version TEXT NOT NULL, binding TEXT NOT NULL, design TEXT NOT NULL, take INTEGER NOT NULL, mime TEXT NOT NULL, audio BLOB NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0
 );
 CREATE TABLE IF NOT EXISTS messages(
   id INTEGER PRIMARY KEY AUTOINCREMENT,
   profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
   role TEXT NOT NULL CHECK(role IN ('user','assistant','tool')),
   content_type TEXT NOT NULL,
   content TEXT NOT NULL,
   created_at INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS message_audio(
   message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
   mime TEXT NOT NULL,audio BLOB NOT NULL
 );
 CREATE INDEX IF NOT EXISTS messages_by_profile ON messages(profile_id,id);`);
  const upsert = db.prepare(`INSERT INTO profiles VALUES(?,?,?)
 ON CONFLICT(id) DO UPDATE SET created=excluded.created,document=excluded.document`);
  const insert =
    db.prepare(`INSERT INTO messages(profile_id,role,content_type,content,created_at)
 VALUES(?,?,?,?,?) RETURNING id,profile_id,role,content_type,content,created_at`);
  function append(id, role, content, created = clock(), type = "text") {
    return insert.get(id, role, type, content, created);
  }
  return {
    db,
    now: clock,
    bond(id, limit = 3) {
      const row = db
        .prepare(
          "SELECT score,delta,reason FROM character_bond WHERE profile_id=?",
        )
        .get(id);
      return {
        ...relationship(row?.score, limit),
        delta: row?.delta ?? 0,
        reason: row?.reason ?? "",
      };
    },
    affect(id) {
      const row = db
        .prepare("SELECT state FROM character_affect WHERE profile_id=?")
        .get(id);
      return row ? JSON.parse(row.state) : undefined;
    },
    saveAffect(id, state) {
      db.prepare("INSERT OR REPLACE INTO character_affect VALUES(?,?)").run(
        id,
        JSON.stringify(state),
      );
    },
    confirmed: (id) =>
      !!db
        .prepare(
          "SELECT 1 FROM character_voices WHERE profile_id=? AND confirmed=1",
        )
        .get(id),
    voice: (id) =>
      db.prepare("SELECT * FROM character_voices WHERE profile_id=?").get(id),
    saveVoice(id, token, version, binding, take, candidate) {
      db.prepare(
        "INSERT OR REPLACE INTO character_voices VALUES(?,?,?,?,?,?,?,?,0)",
      ).run(
        id,
        token,
        version,
        binding,
        JSON.stringify(candidate.design),
        take,
        candidate.mime,
        candidate.bytes,
      );
    },
    confirmVoice(id, token) {
      return (
        db
          .prepare(
            "UPDATE character_voices SET confirmed=1 WHERE profile_id=? AND token=? AND confirmed=0",
          )
          .run(id, token).changes === 1
      );
    },
    clearPreview(id) {
      db.prepare(
        "DELETE FROM character_voices WHERE profile_id=? AND confirmed=0",
      ).run(id);
    },
    history(id, limit = 400, includeThoughts = false) {
      const rows = db
        .prepare(
          `SELECT m.*,a.message_id AS voice FROM messages m LEFT JOIN message_audio a ON a.message_id=m.id
        WHERE m.profile_id=? AND (content_type IN ('text','system','song') OR (?=1 AND content_type='thought'))
        ORDER BY m.id DESC LIMIT ?`,
        )
        .all(id, Number(includeThoughts), limit)
        .reverse();
      return rows.map(({ voice, ...row }) => {
        if (voice) row.voice = true;
        if (row.content_type === "system") {
          row.role = "system";
          Object.assign(row, JSON.parse(row.content));
        }
        if (row.content_type === "thought") row.role = "thought";
        return row;
      });
    },
    recentState(id) {
      return db
        .prepare(
          "SELECT id,created_at,content_type,content FROM messages WHERE profile_id=? AND content_type IN ('thought','action') ORDER BY id DESC LIMIT 4",
        )
        .all(id)
        .reverse();
    },
    recentReminders(id) {
      return db
        .prepare(
          "SELECT created_at,content FROM messages WHERE profile_id=? AND content_type='system' ORDER BY id DESC LIMIT 24",
        )
        .all(id)
        .map((row) => ({
          at: new Date(row.created_at).toISOString(),
          result: JSON.parse(row.content).content,
        }))
        .filter((row) =>
          /^(已记下 ·|记事本到点 ·|这次没有记下|已取消这条提醒|没有找到待执行的提醒|没有新增提醒|记事本暂时不可用)/.test(
            row.result,
          ),
        )
        .slice(0, 4)
        .reverse();
    },
    context(id, limit = 100) {
      return db
        .prepare(
          "SELECT id,role,content,content_type,created_at FROM messages WHERE profile_id=? AND content_type='text' ORDER BY id DESC LIMIT ?",
        )
        .all(id, limit)
        .reverse();
    },
    audio(id, messageId) {
      return db
        .prepare(
          "SELECT audio,mime FROM message_audio JOIN messages ON messages.id=message_id WHERE profile_id=? AND message_id=?",
        )
        .get(id, messageId);
    },
    append,
    recordTurn(id, event, turn) {
      db.exec("BEGIN IMMEDIATE");
      try {
        if (turn.speech && turn.performance !== "sing") {
          const now = clock();
          const sensation = localImpression(
            this.context(id, 32),
            "assistant",
            turn.speech,
            now,
            undefined,
            JSON.parse(this.read(id)),
          );
          turn.affect = perceive(
            turn.affect ?? this.affect(id),
            null,
            now,
            sensation,
          );
        }
        if (turn.affect) this.saveAffect(id, turn.affect);
        const after = event.live
          ? db
              .prepare(
                "SELECT COALESCE(MAX(id),0) AS n FROM messages WHERE profile_id=?",
              )
              .get(id).n
          : append(id, "user", event.message, event.created).id - 1;
        const source = event.live ? turn.bondSource : after + 1;
        let bondChanged = false;
        if (
          turn.bond &&
          source &&
          db
            .prepare(
              "SELECT 1 FROM messages WHERE id=? AND profile_id=? AND role='user'",
            )
            .get(source, id)
        ) {
          const prior = db
            .prepare(
              "SELECT score,last_input FROM character_bond WHERE profile_id=?",
            )
            .get(id);
          if (source > (prior?.last_input ?? 0)) {
            const old = prior?.score ?? 0;
            const score = Math.max(-100, Math.min(100, old + turn.bond.delta));
            db.prepare(
              "INSERT OR REPLACE INTO character_bond VALUES(?,?,?,?,?)",
            ).run(id, score, source, score - old, turn.bond.reason);
            bondChanged = score !== old;
          }
        }
        for (const item of turn.events) {
          if (item.type === "thought")
            append(id, "tool", item.content, clock(), "thought");
          if (item.type === "system") {
            const row = append(
              id,
              "tool",
              JSON.stringify({
                content: item.content,
                sources: item.sources,
                trackId: item.trackId,
                trackTitle: item.trackTitle,
                music: item.music ? true : undefined,
              }),
              clock(),
              "system",
            );
            if (item.music)
              db.prepare("INSERT INTO message_audio VALUES(?,?,?)").run(
                row.id,
                item.music.mime,
                item.music.bytes,
              );
          }
        }
        append(id, "tool", turn.action, clock(), "action");
        if (turn.speech) {
          const reply = append(
            id,
            "assistant",
            turn.speech,
            clock(),
            turn.performance === "sing" ? "song" : "text",
          );
          if (turn.performance !== "sing") this.onReply?.(id, reply.created_at);
          if (turn.audio)
            db.prepare("INSERT INTO message_audio VALUES (?,?,?)").run(
              reply.id,
              turn.audio.mime,
              turn.audio.bytes,
            );
        }
        const messages = this.history(id, 16, event.thoughts).filter(
          (row) => row.id > after,
        );
        db.exec("COMMIT");
        return {
          messages,
          action: turn.action,
          clip: turn.clip,
          studioChanged: turn.studioChanged,
          worldChanged: bondChanged || turn.worldChanged,
          notesChanged: turn.notesChanged,
          affect: turn.affect,
          speaker: turn.speaker,
          performance: turn.performance,
        };
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    list: () =>
      db
        .prepare("SELECT document FROM profiles ORDER BY created DESC")
        .all()
        .map((row) => JSON.parse(row.document)),
    read: (id) =>
      db.prepare("SELECT document FROM profiles WHERE id=?").get(id)?.document,
    save: (p) => upsert.run(p.id, p.created, JSON.stringify(p)),
    remove: (id) => db.prepare("DELETE FROM profiles WHERE id=?").run(id),
    check: () => db.prepare("SELECT id FROM profiles LIMIT 1").get(),
    close: () => db.close(),
  };
}
