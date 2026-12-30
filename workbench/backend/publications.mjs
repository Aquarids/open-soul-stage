import { writeIssue, writingInput } from "../../src/modules/world/writing.mjs";
import {
  dayRange,
  issue,
  yesterday,
} from "../../src/modules/world/publications.mjs";
import { localDay } from "../../src/modules/behavior/life.mjs";

export function publicationApi({
  store,
  worlds,
  workshop,
  environment,
  scenes,
  memory,
  soul,
  management,
}) {
  const { db } = store;
  const witnessed = db.prepare(
    "SELECT 1 FROM experience_world x JOIN messages m ON m.id=x.message WHERE x.save=? AND m.profile_id=? AND m.created_at>=? AND m.created_at<? LIMIT 1",
  );
  const actions =
    db.prepare(`SELECT r.at,r.room,r.actor,r.kind,r.title, CASE WHEN r.actor=? THEN r.detail END detail,
  json_extract(p.document,'$.identity.name') name FROM world_results r JOIN profiles p ON p.id=r.actor
  WHERE save=? AND at>=? AND at<? AND (actor=? OR (? IS NULL AND room NOT LIKE 'home:%'))
  ORDER BY r.at,r.id`);
  const publicEvents = db.prepare(
    "SELECT seq,at,actor,name,kind,text FROM public_events WHERE save=? AND at>=? AND at<? AND (? IS NULL OR actor=?) ORDER BY seq",
  );
  const note = db.prepare(
    "INSERT INTO private_counts VALUES(?,?,?,1) ON CONFLICT(save,actor,day) DO UPDATE SET replies=replies+1",
  );
  const count = db.prepare(
    "SELECT replies FROM private_counts WHERE save=? AND actor=? AND day=?",
  );
  const available = (scope, actor) =>
    workshop
      .available(actor)
      .filter((m) => m.entry === "publication" && m.scope === scope);
  store.onReply = (id, at) => {
    if (available("character", id).some((m) => m.sections.includes("contact")))
      note.run(worlds.current().id, id, localDay(at, environment.zone()).day);
  };
  function collect(program, actor, day, save, zone) {
    const [from, to] = dayRange(day, zone);
    const events = new Map(
      publicEvents.all(save, from, to, actor, actor).map((v) => [v.seq, v]),
    );
    for (const e of worlds.shared.events) {
      if (
        e.at < from ||
        e.at >= to ||
        e.actor === "user" ||
        (actor && actor !== e.actor) ||
        events.has(e.n)
      )
        continue;
      if (
        e.kind === "environment" ||
        (e.kind === "speech" &&
          (!e.room?.startsWith("home:") || e.channel === "world"))
      )
        events.set(e.n, e);
    }
    const title = actor
      ? JSON.parse(store.read(actor)).identity.name
      : (scenes.town()?.title ?? worlds.pack().name);
    const view = issue({
      program,
      day,
      zone,
      title,
      actor,
      actions: actions.all(actor, save, from, to, actor, actor),
      events: [...events.values()],
      replies: actor ? (count.get(save, actor, day)?.replies ?? 0) : 0,
    });
    view.hasMaterial = !!(
      view.rows.length ||
      view.stats.some(([, n]) => n > 0) ||
      (actor && witnessed.get(save, actor, from, to))
    );
    return view;
  }

  db.exec(`CREATE TABLE IF NOT EXISTS publications(
    save INTEGER NOT NULL REFERENCES world_saves(id) ON DELETE CASCADE,
    program TEXT NOT NULL,owner TEXT NOT NULL, day TEXT NOT NULL,
    status TEXT NOT NULL,article TEXT,PRIMARY KEY(save,program,owner,day));
    CREATE TRIGGER IF NOT EXISTS delete_diary AFTER DELETE ON profiles
    BEGIN DELETE FROM publications WHERE owner=OLD.id; END;
    CREATE TABLE IF NOT EXISTS publication_calendar(
    save INTEGER NOT NULL REFERENCES world_saves(id) ON DELETE CASCADE,
    program TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(save,program));
    UPDATE publications SET status='failed' WHERE status='writing';`);
  const get = db.prepare(
    "SELECT status,article FROM publications WHERE save=? AND program=? AND owner=? AND day=?",
  );
  const claim = db.prepare(
    "INSERT INTO publications VALUES(?,?,?,?,'writing',NULL) ON CONFLICT(save,program,owner,day) DO UPDATE SET status='writing' WHERE status='failed'",
  );
  const finish = db.prepare(
    "UPDATE publications SET status=?,article=? WHERE save=? AND program=? AND owner=? AND day=? AND status='writing'",
  );
  const cursor = db.prepare(
    "SELECT day FROM publication_calendar WHERE save=? AND program=?",
  );
  const advance = db.prepare(
    "INSERT OR REPLACE INTO publication_calendar VALUES(?,?,?)",
  );
  const authors = db.prepare(
    "SELECT profile_id id FROM character_voices WHERE confirmed=1",
  );
  const key = (program, actor, day, save) => [
    save,
    program.id,
    actor ?? "",
    day,
  ];

  let queue = Promise.resolve();
  function schedule(program, actor, day, save, zone, edition, retry) {
    const id = key(program, actor, day, save);
    const source = edition.personal ? soul : management;
    if (!edition.hasMaterial || !program.writer || (!retry && get.get(...id)))
      return;
    if (!claim.run(...id).changes) return;
    const active = () =>
      worlds.current().id === save &&
      environment.zone() === zone &&
      (!actor || store.confirmed(actor)) &&
      available(program.scope, actor).some(
        (m) => m.id === program.id && m.version === program.version,
      );
    queue = queue
      .then(async () => {
        if (!active()) throw Error("stale");
        const client = source();
        if (!client) throw Error("unavailable");
        let personal;
        if (edition.personal) {
          const [from, to] = dayRange(day, zone);
          const topic = edition.entries.map((e) => e.text).join(" ");
          const context = worlds.context();
          const single =
            worlds.list().saves.filter((v) => v.name === context.saveName)
              .length === 1;
          const prefix = single
            ? "共享世界 · " + context.name + " · " + context.saveName + " · "
            : null;
          personal = {
            profile: JSON.parse(store.read(actor)),
            memory: memory.journal(actor, save, from, to, topic, prefix),
          };
        }
        const input = writingInput(edition, worlds.context().setting, personal);
        const article = await writeIssue(client, edition, input);
        if (!active()) throw Error("stale");
        finish.run("ready", JSON.stringify(article), ...id);
      })
      .catch((e) => {
        console.warn("[publication]", program.id, day, e.name);
        finish.run("failed", null, ...id);
      });
  }
  function tick() {
    const save = worlds.current().id,
      zone = environment.zone(),
      now = environment.clock().now;
    const today = localDay(now, zone).day;
    for (const program of workshop
      .available()
      .filter((m) => m.entry === "publication" && m.writer)) {
      const last = cursor.get(save, program.id)?.day;
      if (last === today) continue;
      if (last && last < today) {
        const day = yesterday(now, zone);
        for (const { id: actor } of program.scope === "world"
          ? [{ id: null }]
          : authors.all()) {
          if (!available(program.scope, actor).some((m) => m.id === program.id))
            continue;
          if (get.get(...key(program, actor, day, save))) continue;
          schedule(
            program,
            actor,
            day,
            save,
            zone,
            collect(program, actor, day, save, zone),
            false,
          );
        }
      }
      advance.run(save, program.id, today);
    }
  }
  function publications(req, res, next) {
    const u = new URL(req.url, "http://localhost");
    if (u.pathname !== "/api/publications") return next();
    const send = (code, data) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    const requested = req.method === "POST";
    if (requested && req.headers.origin !== "http://" + req.headers.host)
      return send(403, {});
    if (!requested && req.method !== "GET") return send(405, {});
    const q = u.searchParams;
    const actor = q.has("actor") ? q.get("actor") : null;
    if (actor !== null && (!actor || !store.confirmed(actor)))
      return send(404, { error: "没有这个角色" });
    const scope = actor === null ? "world" : "character";
    const programs = available(scope, actor);
    const save = worlds.current().id;
    const zone = environment.zone();
    const latest = yesterday(environment.clock().now, zone);
    if (!q.has("program"))
      return send(200, {
        latest,
        save,
        programs: programs.map(({ id, name }) => ({ id, name })),
      });
    const program = programs.find((m) => m.id === q.get("program"));
    if (!program) return send(404, { error: "这个功能包尚未启用。" });
    if (Number(q.get("save")) !== save)
      return send(409, { error: "世界已切换，请重新打开。" });
    const day = q.get("day") || latest;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > latest || day < "1970-01-01")
      return send(400, { error: "请选择已结束的日期。" });

    let edition;
    try {
      edition = collect(program, actor, day, save, zone);
    } catch (e) {
      if (e instanceof RangeError) return send(400, { error: "日期无效。" });
      throw e;
    }
    if (requested) {
      if (!program.writer) return send(409, { error: "请先更新功能包。" });
      if (!edition.hasMaterial)
        return send(409, { error: "这一天没有可写的记录。" });
      schedule(program, actor, day, save, zone, edition, true);
    }
    const record = get.get(...key(program, actor, day, save));
    const { entries, ...view } = edition;
    return send(200, {
      ...view,
      status: record?.status ?? (program.writer ? "missing" : "upgrade"),
      article: record?.article ? JSON.parse(record.article) : null,
    });
  }
  return {
    api: publications,
    tick() {
      try {
        tick();
      } catch (e) {
        console.warn("[publication-tick]", e.name);
      }
    },
  };
}
