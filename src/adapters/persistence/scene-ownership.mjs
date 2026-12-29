export function activeWorldId(db) {
  return db.prepare("SELECT world_id FROM world_saves WHERE active=1").get()
    .world_id;
}
export function decorOwner(db, id, loc) {
  const current = db
    .prepare("SELECT id,world_id FROM world_saves WHERE active=1")
    .get();
  if (["home", "bedroom", "kitchen", "bathroom"].includes(loc))
    return current.id === 1 ? id : "save:" + current.id + ":" + id;
  return "save:" + current.id;
}
