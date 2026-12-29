export function avatarStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS avatar_refs(
 id INTEGER PRIMARY KEY,profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 brief TEXT NOT NULL, source TEXT, design TEXT NOT NULL, note TEXT NOT NULL, image TEXT NOT NULL,review TEXT,approved INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS refs_by_profile ON avatar_refs(profile,id);
 CREATE TABLE IF NOT EXISTS avatar_models(
 profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,version TEXT NOT NULL,route TEXT NOT NULL,entry TEXT NOT NULL,zip BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_attire(profile TEXT PRIMARY KEY REFERENCES avatar_models(profile) ON DELETE CASCADE,version TEXT NOT NULL,appearance TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_workspace(
 profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 panel TEXT NOT NULL,selected INTEGER,model_ref INTEGER,failure TEXT NOT NULL DEFAULT '');
 CREATE TABLE IF NOT EXISTS avatar_feedback(
 id INTEGER PRIMARY KEY,profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,role TEXT NOT NULL,content TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_materials(
 revision INTEGER PRIMARY KEY REFERENCES avatar_refs(id) ON DELETE CASCADE,
 spec TEXT NOT NULL, sheet BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_rear(
 revision INTEGER PRIMARY KEY REFERENCES avatar_refs(id) ON DELETE CASCADE,
 sheet BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_faces(
 revision INTEGER PRIMARY KEY REFERENCES avatar_refs(id) ON DELETE CASCADE,
 sheet BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_mouths(
 revision INTEGER PRIMARY KEY REFERENCES avatar_refs(id) ON DELETE CASCADE,
 sheet BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_repairs(
 profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, used INTEGER NOT NULL, budget INTEGER NOT NULL, kind TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS avatar_files(
 profile TEXT NOT NULL REFERENCES avatar_models(profile) ON DELETE CASCADE,path TEXT NOT NULL,data BLOB NOT NULL,PRIMARY KEY(profile,path));`);
  const saveFile = db.prepare("INSERT INTO avatar_files VALUES (?,?,?)");
  const original =
    "source IS NULL AND note='直接使用上传的立绘' AND design='用户提供的完整立绘。'";
  const focus =
    db.prepare(`INSERT INTO avatar_workspace(profile,panel,selected) VALUES(?,?,?)
 ON CONFLICT(profile) DO UPDATE SET panel=excluded.panel, selected=excluded.selected,failure=''`);
  return {
    messages(id) {
      return db
        .prepare(
          "SELECT id,revision,role,content FROM avatar_feedback WHERE profile=? ORDER BY id DESC LIMIT 30",
        )
        .all(id)
        .reverse();
    },
    say(id, revision, role, content) {
      db.prepare(
        "INSERT INTO avatar_feedback(profile,revision,role,content) VALUES(?,?,?,?)",
      ).run(id, revision, role, content);
    },
    readMaterials(revision) {
      const row = db
        .prepare("SELECT spec,sheet FROM avatar_materials WHERE revision=?")
        .get(revision);
      const rear = db
        .prepare("SELECT sheet FROM avatar_rear WHERE revision=?")
        .get(revision);
      const face = db
        .prepare("SELECT sheet FROM avatar_faces WHERE revision=?")
        .get(revision);
      const mouth = db
        .prepare("SELECT sheet FROM avatar_mouths WHERE revision=?")
        .get(revision);
      if (row)
        return {
          spec: {
            ...JSON.parse(row.spec),
            rearSheet: rear
              ? Buffer.from(rear.sheet).toString("base64")
              : undefined,
            faceSheet: face
              ? Buffer.from(face.sheet).toString("base64")
              : undefined,
            mouthSheet: mouth
              ? Buffer.from(mouth.sheet).toString("base64")
              : undefined,
          },
          sheet: Buffer.from(row.sheet).toString("base64"),
        };
    },
    materials(revision, spec, sheet) {
      const { mouthSheet, faceSheet, rearSheet, ...geometry } = spec;
      if (rearSheet)
        db.prepare("INSERT OR REPLACE INTO avatar_rear VALUES(?,?)").run(
          revision,
          Buffer.from(rearSheet, "base64"),
        );
      if (faceSheet)
        db.prepare("INSERT OR REPLACE INTO avatar_faces VALUES(?,?)").run(
          revision,
          Buffer.from(faceSheet, "base64"),
        );
      if (mouthSheet)
        db.prepare("INSERT OR REPLACE INTO avatar_mouths VALUES(?,?)").run(
          revision,
          Buffer.from(mouthSheet, "base64"),
        );
      db.prepare("INSERT OR REPLACE INTO avatar_materials VALUES(?,?,?)").run(
        revision,
        JSON.stringify(geometry),
        Buffer.from(sheet, "base64"),
      );
    },
    repair(id) {
      return (
        db
          .prepare(
            "SELECT revision,used,budget,kind FROM avatar_repairs WHERE profile=?",
          )
          .get(id) || null
      );
    },
    recordRepair(id, revision, used, budget, kind) {
      db.prepare("INSERT OR REPLACE INTO avatar_repairs VALUES(?,?,?,?,?)").run(
        id,
        revision,
        used,
        budget,
        kind,
      );
    },
    saveCorrection(id, ref, note, result, used, budget) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const revision = this.add(
          id,
          ref.brief,
          ref.source,
          note,
          result,
        ).lastInsertRowid;
        this.approve(id, revision);
        this.focus(id, "build", revision);
        this.recordRepair(
          id,
          revision,
          used,
          budget,
          used ? "draw" : "feedback",
        );
        db.exec("COMMIT");
        return this.ref(id, revision);
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    overview() {
      return db
        .prepare(
          `SELECT w.profile,w.panel,w.selected,w.model_ref modelRef,m.version,m.route,
      CASE WHEN w.failure<>'' THEN 1 ELSE 0 END failed
      FROM avatar_workspace w LEFT JOIN avatar_models m ON m.profile=w.profile`,
        )
        .all();
    },
    focus: (id, panel, revision) => focus.run(id, panel, revision),
    failure(id, message) {
      db.prepare(
        `INSERT INTO avatar_workspace(profile,panel,failure) SELECT id,'reference',? FROM profiles WHERE id=?
      ON CONFLICT(profile) DO UPDATE SET failure=excluded.failure`,
      ).run(message, id);
    },
    profile(id) {
      const row = db
        .prepare("SELECT document FROM profiles WHERE id=?")
        .get(id);
      return row && JSON.parse(row.document);
    },
    state(id) {
      const revisions = db
        .prepare(
          `SELECT id,brief,note,design,review,approved,source IS NOT NULL hasSource,EXISTS(SELECT 1 FROM avatar_materials WHERE revision=avatar_refs.id) hasMaterials,(${original}) rawUpload FROM avatar_refs WHERE profile=? ORDER BY id DESC`,
        )
        .all(id);
      const model = db
        .prepare(
          "SELECT version,entry,route,EXISTS(SELECT 1 FROM avatar_files f WHERE f.profile=avatar_models.profile AND f.path='landmarks.png') AS annotated,EXISTS(SELECT 1 FROM avatar_files f WHERE f.profile=avatar_models.profile AND f.path='poses.png') AS poses,EXISTS(SELECT 1 FROM avatar_files f WHERE f.profile=avatar_models.profile AND f.path='mouths.png') AS mouths,EXISTS(SELECT 1 FROM avatar_files f WHERE f.profile=avatar_models.profile AND f.path='face.png') AS face FROM avatar_models WHERE profile=?",
        )
        .get(id);
      const workspace = db
        .prepare(
          "SELECT panel,selected,model_ref modelRef,failure FROM avatar_workspace WHERE profile=?",
        )
        .get(id);
      return {
        revisions,
        model: model || null,
        workspace: workspace || null,
        feedback: this.messages(id),
      };
    },
    ref: (id, revision) =>
      db
        .prepare(
          `SELECT *, (${original}) rawUpload FROM avatar_refs WHERE profile=? AND id=?`,
        )
        .get(id, revision),
    add: (id, brief, source, note, { design, image }) =>
      db
        .prepare(
          "INSERT INTO avatar_refs(profile,brief,source,note,design,image) VALUES(?,?,?,?,?,?)",
        )
        .run(id, brief, source || null, note, design, image),
    approve(id, revision) {
      db.prepare("UPDATE avatar_refs SET approved=(id=?) WHERE profile=?").run(
        revision,
        id,
      );
    },
    review(id, revision, text) {
      db.prepare(
        "UPDATE avatar_refs SET review=? WHERE profile=? AND id=?",
      ).run(text, id, revision);
    },
    saveModel(
      id,
      route,
      zip,
      { entry, files, attire },
      revision = null,
      tuning,
      expectedVersion,
    ) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const version = crypto.randomUUID();
        if (expectedVersion) {
          const previous = db
            .prepare(
              "SELECT version,model_ref FROM avatar_models JOIN avatar_workspace USING(profile) WHERE profile=?",
            )
            .get(id);
          if (
            previous?.version !== expectedVersion ||
            previous.model_ref !== revision
          )
            throw Error("model changed");
          const bound = db
            .prepare(
              "UPDATE character_voices SET version=? WHERE profile_id=? AND confirmed=1 AND version=?",
            )
            .run(version, id, expectedVersion);
          if (bound.changes !== 1) throw Error("voice changed");
        }
        db.prepare("DELETE FROM avatar_models WHERE profile=?").run(id);
        db.prepare("INSERT INTO avatar_models VALUES(?,?,?,?,?)").run(
          id,
          version,
          route,
          entry,
          zip,
        );
        if (typeof attire === "string" && attire.trim())
          db.prepare("INSERT INTO avatar_attire VALUES (?,?,?)").run(
            id,
            version,
            attire.trim().slice(0, 100),
          );
        for (const [path, bytes] of Object.entries(files))
          saveFile.run(id, path, Buffer.from(bytes, "base64"));
        if (tuning) this.materials(revision, tuning.spec, tuning.sheet);
        if (revision) this.approve(id, revision);
        focus.run(id, "live", revision);
        db.prepare(
          "UPDATE avatar_workspace SET model_ref=? WHERE profile=?",
        ).run(revision, id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    file: (id, version, path) =>
      db
        .prepare(
          "SELECT data FROM avatar_files JOIN avatar_models USING(profile) WHERE profile=? AND version=? AND path=?",
        )
        .get(id, version, path)?.data,
    zip: (id) =>
      db.prepare("SELECT zip FROM avatar_models WHERE profile=?").get(id)?.zip,
  };
}
