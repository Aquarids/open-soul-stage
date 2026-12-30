import { randomUUID } from "node:crypto";

export function notebook(
  db,
  { now = Date.now, rate = () => 1, grace = 1200 } = {},
) {
  db.exec(`CREATE TABLE IF NOT EXISTS reminders(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 task TEXT NOT NULL, reason TEXT NOT NULL, due INTEGER NOT NULL, zone TEXT NOT NULL,
 status TEXT NOT NULL, created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS due_notes ON reminders(status,due,owner);`);
  const next = db.prepare(
    "SELECT due FROM reminders WHERE status='pending' ORDER BY due LIMIT 1",
  );
  const list = (owner) =>
    db
      .prepare(
        "SELECT id,task,reason,due,zone FROM reminders WHERE owner=? AND status='pending' ORDER BY due",
      )
      .all(owner);
  let timer, dispatch;
  function arm() {
    clearTimeout(timer);
    if (!dispatch) return;
    const row = next.get();
    if (!row) return;
    timer = setTimeout(
      fire,
      Math.max(1, Math.min(2147483000, (row.due + grace - now()) / rate())),
    );
    timer.unref?.();
  }
  function take(owner) {
    const rows = db
      .prepare(
        "UPDATE reminders SET status='triggered' WHERE owner=? AND status='pending' AND due<=? RETURNING id,task,due,zone",
      )
      .all(owner, now());
    arm();
    return rows.sort((a, b) => a.due - b.due);
  }
  function fire() {
    const owners = db
      .prepare(
        "SELECT DISTINCT owner FROM reminders WHERE status='pending' AND due<=?",
      )
      .all(now() - grace);
    for (const { owner } of owners) {
      const due = take(owner);
      if (!due.length) continue;
      Promise.resolve()
        .then(() => dispatch(owner, due))
        .catch(() => {
          for (const item of due)
            db.prepare("UPDATE reminders SET status='failed' WHERE id=?").run(
              item.id,
            );
        });
    }
    arm();
  }
  return {
    list,
    take,
    rearm: arm,
    start(run) {
      dispatch = run;
      arm();
    },
    close() {
      clearTimeout(timer);
      dispatch = null;
    },
    cancel(owner, id) {
      const ok =
        db
          .prepare(
            "UPDATE reminders SET status='cancelled' WHERE owner=? AND id=? AND status='pending'",
          )
          .run(owner, id).changes === 1;
      arm();
      return ok;
    },
    add(owner, call, zone = "UTC") {
      const task = typeof call.task === "string" ? call.task.trim() : "",
        reason = typeof call.reason === "string" ? call.reason.trim() : "";
      if (
        call.important !== true ||
        !reason ||
        reason.length > 120 ||
        !task ||
        task.length > 300
      )
        return null;
      const current = now();
      if (
        [call.seconds, call.minutes, call.at].filter((x) => x != null)
          .length !== 1
      )
        return null;
      const due =
        Number.isInteger(call.seconds) && call.seconds >= 1
          ? current + call.seconds * 1000
          : Number.isInteger(call.minutes) && call.minutes >= 1
            ? current + call.minutes * 60000
            : typeof call.at === "string" && /(Z|[+-]\d\d:\d\d)$/.test(call.at)
              ? Date.parse(call.at)
              : NaN;
      if (
        !Number.isSafeInteger(due) ||
        due <= current ||
        due - current > 366 * 86400000
      )
        return null;
      const pending = list(owner),
        same = pending.find(
          (n) => n.task === task && Math.abs(n.due - due) < 1000,
        );
      if (same) return same;
      try {
        new Intl.DateTimeFormat("zh-CN", { timeZone: zone });
      } catch {
        zone = "UTC";
      }
      const id = randomUUID();
      db.prepare("INSERT INTO reminders VALUES(?,?,?,?,?,?,'pending',?)").run(
        id,
        owner,
        task,
        reason,
        due,
        zone,
        current,
      );
      arm();
      return { id, task, reason, due, zone };
    },
  };
}
