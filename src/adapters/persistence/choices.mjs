export function characterChoices(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS character_choices(
 owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 choice TEXT NOT NULL,belief TEXT NOT NULL,PRIMARY KEY(owner,message_id))`);
  const add =
    db.prepare(`INSERT OR REPLACE INTO character_choices SELECT profile_id,id,?,? FROM messages
  WHERE profile_id=? AND id=? AND role='user'`);
  const prune = db.prepare(
    "DELETE FROM character_choices WHERE owner=? AND message_id NOT IN (SELECT message_id FROM character_choices WHERE owner=? ORDER BY message_id DESC LIMIT 8)",
  );
  const recent =
    db.prepare(`SELECT c.choice,c.belief,substr(m.content,1,100) request,m.created_at AS at FROM character_choices c
 JOIN messages m ON m.id=c.message_id AND m.profile_id=c.owner WHERE c.owner=? ORDER BY c.message_id DESC LIMIT 4`);
  return {
    record(owner, id, decision) {
      if (
        !["decline", "later", "discuss", "accept", "verify"].includes(
          decision.choice,
        )
      )
        return;
      const belief = [
        "supported",
        "uncertain",
        "conflict",
        "subjective",
      ].includes(decision.belief)
        ? decision.belief
        : "none";
      add.run(decision.choice, belief, owner, id);
      prune.run(owner, owner);
    },
    recent: (owner) => recent.all(owner),
  };
}
