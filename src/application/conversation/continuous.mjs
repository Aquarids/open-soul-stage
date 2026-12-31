export function continuousControl(db, now = Date.now) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS continuous_thought(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,next_at INTEGER NOT NULL)",
  );
  const read = db.prepare(
    "SELECT next_at FROM continuous_thought WHERE owner=?",
  );
  const online = new Map();
  const active = (id) => !!read.get(id);
  const set = (id, on) => {
    if (on)
      db.prepare("INSERT OR IGNORE INTO continuous_thought VALUES(?,?)").run(
        id,
        now(),
      );
    else {
      db.prepare("DELETE FROM continuous_thought WHERE owner=?").run(id);
      online.delete(id);
    }
  };
  const checkIn = (id) => {
    if (active(id)) online.set(id, now() + 7000);
  };
  const claim = (id) =>
    db
      .prepare(
        "UPDATE continuous_thought SET next_at=? WHERE owner=? AND next_at<=?",
      )
      .run(now() + 3000, id, now()).changes === 1;
  const finish = (id, failed = false) =>
    db
      .prepare("UPDATE continuous_thought SET next_at=? WHERE owner=?")
      .run(now() + (failed ? 30000 : 3000), id);
  const listDue = db.prepare(
    "SELECT owner FROM continuous_thought WHERE next_at<=?",
  );
  const due = () =>
    listDue
      .all(now())
      .map((r) => r.owner)
      .filter((id) => (online.get(id) ?? 0) <= now());
  return {
    active,
    set,
    checkIn,
    claim,
    finish,
    due,
    delay(id) {
      const row = read.get(id);
      return row ? Math.max(0, row.next_at - now()) : null;
    },
  };
}

export function continuousRunner(store, agents, services) {
  const { world, memory, continuous: control, studio } = services;
  let timer;
  const running = new Set();
  async function run(id) {
    if (
      running.has(id) ||
      !agents.sleeping(id) ||
      services.community?.restoring?.(id) ||
      services.community?.active?.(id)
    )
      return;
    if (!store.confirmed(id) || memory.sleeping(id)) {
      control.set(id, false);
      return;
    }
    if (!control.claim(id)) return;
    running.add(id);
    let failed = true;
    try {
      const item = studio?.store.pending(id);
      const wardrobe = item ? studio.store.claim(id, item.id) : undefined;
      const result = await agents.enqueue(id, {
        wake: true,
        continuous: true,
        live: true,
        offline: true,
        wardrobe,
        message: "",
        created: store.now(),
        timeZone: world.snapshot(id).clock.zone,
        session: crypto.randomUUID(),
        signal: new AbortController().signal,
        voice: false,
        thoughts: false,
        push() {},
        deliver: async (turn) => {
          if (turn.action?.startsWith("dress:") && studio) {
            const key = turn.action.slice(6);
            studio.wear(id, key === "original" ? null : key, true);
            return { status: "equipped" };
          }
          return { status: "offline" };
        },
      });
      failed = !!result.failed;
    } catch {
      console.warn("[continuous]", id, "turn_failed");
    } finally {
      running.delete(id);
      control.finish(id, failed);
      if (control.active(id)) world.touch(id);
    }
  }
  async function tick() {
    await Promise.all(control.due().map(run));
  }
  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(
        () =>
          void tick().catch(() => console.warn("[continuous] scheduler_error")),
        1000,
      );
      timer.unref();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
