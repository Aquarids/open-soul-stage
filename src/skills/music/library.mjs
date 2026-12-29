import { createHash } from "node:crypto";
export const limit = 48 * 1024 * 1024;
export const normalize = (s) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
export function libraryStore(db, encode) {
  db.exec(`CREATE TABLE IF NOT EXISTS music_assets(
 id TEXT PRIMARY KEY,title TEXT NOT NULL,audio BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS music_names(
 name TEXT NOT NULL,asset TEXT NOT NULL REFERENCES music_assets(id) ON DELETE CASCADE,
 PRIMARY KEY(name,asset));`);
  const list = () =>
    db.prepare("SELECT id,title FROM music_assets ORDER BY rowid").all();
  const byId = (id) =>
    db.prepare("SELECT id,title FROM music_assets WHERE id=?").get(id);
  async function save(title, bytes) {
    if (!normalize(title) || !bytes.length || bytes.length > limit)
      throw Error("invalid track");
    const id = createHash("sha256").update(bytes).digest("hex");
    if (!byId(id)) {
      const audio = await encode(bytes);
      db.prepare("INSERT OR IGNORE INTO music_assets VALUES(?,?,?)").run(
        id,
        title,
        audio,
      );
    }
    db.prepare("INSERT OR IGNORE INTO music_names VALUES(?,?)").run(
      normalize(title),
      id,
    );
    return byId(id);
  }
  function find(title) {
    const key = normalize(title);
    if (!key) return;
    const hits = db
      .prepare("SELECT DISTINCT asset FROM music_names WHERE name=?")
      .all(key);
    if (hits.length === 1) return byId(hits[0].asset);
    const partial = db
      .prepare(
        "SELECT DISTINCT asset FROM music_names WHERE instr(name,?)>0 LIMIT 2",
      )
      .all(key);
    if (partial.length === 1) return byId(partial[0].asset);
    if (partial.length > 1) return { ambiguous: true };
  }
  return { save, find, list };
}
