export function ensurePresence(db) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS stage_presence(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,away TEXT,held TEXT)",
  );
}
