import { validate } from "./program.mjs";
export const isSkill = (kind) => kind === "skill" || kind === "workflow";
export const runtime = "soulstage-extension/1";
export function checkpoints(db, transaction) {
  db.exec(`CREATE TABLE IF NOT EXISTS evolution_snapshots(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 parent INTEGER NOT NULL, label TEXT NOT NULL, trigger TEXT NOT NULL, runtime TEXT NOT NULL,
 manifest TEXT NOT NULL, created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS evolution_head(singleton INTEGER PRIMARY KEY CHECK(singleton=1), current INTEGER NOT NULL, epoch INTEGER NOT NULL);`);
  const pointer = () =>
    db.prepare("SELECT current,epoch FROM evolution_head").get() ?? {
      current: 0,
      epoch: 0,
    };
  const ids = () =>
    db
      .prepare(
        "SELECT id FROM evolution_versions WHERE status='active' AND kind NOT IN ('skill','workflow') ORDER BY id",
      )
      .all()
      .map((r) => r.id);
  function save(label, trigger) {
    if (typeof label !== "string" || !label.trim()) throw Error("缺少版本名");
    const id = Number(
      db
        .prepare(
          "INSERT INTO evolution_snapshots(parent,label,trigger,runtime,manifest,created) VALUES(?,?,?,?,?,?)",
        )
        .run(
          pointer().current,
          label.trim().slice(0, 100),
          trigger,
          runtime,
          JSON.stringify(ids()),
          Date.now(),
        ).lastInsertRowid,
    );
    db.prepare(
      "INSERT INTO evolution_head VALUES(1,?,0) ON CONFLICT(singleton) DO UPDATE SET current=excluded.current",
    ).run(id);

    return id;
  }
  function switchTo(id) {
    if (!Number.isSafeInteger(id) || id < 0) throw Error("无效版本");
    return transaction(() => {
      const row = id
        ? db
            .prepare(
              "SELECT runtime,manifest FROM evolution_snapshots WHERE id=?",
            )
            .get(id)
        : null;
      if (id && row?.runtime !== runtime) throw Error("版本不可用");
      const target = row ? JSON.parse(row.manifest) : [];
      db.prepare(
        "UPDATE evolution_versions SET status='archived' WHERE status='active' AND kind NOT IN ('skill','workflow')",
      ).run();
      for (const key of target) {
        const version = db
          .prepare(
            "SELECT kind,steps FROM evolution_versions WHERE id=? AND fault IS NULL AND kind NOT IN ('skill','workflow')",
          )
          .get(key);
        if (!version) throw Error("快照包含故障版本");
        validate(
          version.kind,
          [],
          JSON.parse(version.steps).map((step, index) => ({
            op: "insert",
            index,
            step,
          })),
        );
        const result = db
          .prepare(
            "UPDATE evolution_versions SET status='active' WHERE id=? AND fault IS NULL AND kind NOT IN ('skill','workflow')",
          )
          .run(key);
        if (result.changes !== 1) throw Error("快照包含故障版本");
      }
      db.prepare(
        "INSERT INTO evolution_head VALUES(1,?,1) ON CONFLICT(singleton) DO UPDATE SET current=excluded.current,epoch=epoch+1",
      ).run(id);
      return id;
    });
  }
  function history() {
    const failed = new Set(
      db
        .prepare("SELECT id FROM evolution_versions WHERE fault IS NOT NULL")
        .all()
        .map((row) => row.id),
    );
    const rows = db
      .prepare("SELECT * FROM evolution_snapshots ORDER BY id DESC")
      .all()
      .map((row) => {
        const manifest = JSON.parse(row.manifest);
        return {
          ...row,
          manifest,
          blocked:
            row.runtime !== runtime || manifest.some((id) => failed.has(id)),
        };
      });
    return { runtime, current: pointer().current, checkpoints: rows };
  }
  return { pointer, save, history, switchTo };
}
