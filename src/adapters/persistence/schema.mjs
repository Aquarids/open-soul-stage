export const schemaVersion = 1;
export function openSchema(db) {
  const version = db.prepare("PRAGMA user_version").get().user_version;
  if (version > schemaVersion)
    throw Error("数据库版本高于当前平台，拒绝降级。请使用较新的工作台镜像。");
  if (version && version < schemaVersion)
    throw Error("数据版本过旧，请先升级数据库。");
  db.exec("PRAGMA foreign_keys=ON");
  if (!version) db.exec("PRAGMA user_version=" + schemaVersion);
}
