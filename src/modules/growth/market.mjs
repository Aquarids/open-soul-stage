import { packageTypeMatches } from "../world/world-pack.mjs";
import { supported } from "../world/dimensions.mjs";
import { readManifest } from "./archive.mjs";
import {
  compareVersions,
  validId,
  validVersion,
} from "../workshop/registry.mjs";

export function marketCapabilities(
  db,
  { transaction, publish, rollback, active, snapshots, occupied },
) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS market_capabilities(revision INTEGER PRIMARY KEY REFERENCES evolution_versions(id) ON DELETE CASCADE,id TEXT NOT NULL,version TEXT NOT NULL,meta TEXT NOT NULL)",
  );
  const rows = db.prepare(
    "SELECT p.revision,p.meta FROM market_capabilities p JOIN evolution_versions v ON p.revision=v.id WHERE v.status='active'",
  );
  const list = () =>
    rows.all().map((r) => ({ ...JSON.parse(r.meta), revision: r.revision }));
  const has = (id) =>
    !!db
      .prepare("SELECT 1 FROM market_capabilities WHERE id=? LIMIT 1")
      .get(id);
  function install(value, source, { preserveLocal = false } = {}) {
    const { id, name, description = "", author = "", version } = value ?? {};
    if (
      !validId(id) ||
      !packageTypeMatches(id, "capability") ||
      !validVersion(version) ||
      typeof name !== "string" ||
      typeof description !== "string" ||
      description.length > 300 ||
      typeof author !== "string" ||
      author.length > 80 ||
      value.extensions?.length !== 1 ||
      occupied(id)
    )
      throw Error("基础能力清单或 ID 无效。");
    if (
      source?.worlds &&
      JSON.stringify(supported(value)) !== JSON.stringify(source.worlds)
    )
      throw Error("基础能力世界类型不匹配");
    const { extensions } = readManifest(value);
    const item = extensions[0];
    const requires = item?.requires ?? {};
    if (
      source &&
      JSON.stringify(source.requires ?? {}) !== JSON.stringify(requires)
    )
      throw Error("基础能力运行依赖与清单不一致。");
    if (
      !item ||
      item.title !== name ||
      (source &&
        (source.kind !== item.kind ||
          source.id !== id ||
          source.name !== name ||
          source.version !== version))
    )
      throw Error("基础能力与清单不匹配。");
    const prior = db
      .prepare(
        "SELECT v.kind,v.title,v.steps,p.version,p.meta FROM market_capabilities p JOIN evolution_versions v ON v.id=p.revision WHERE p.id=?",
      )
      .all(id);
    for (const saved of prior) {
      if (saved.kind !== item.kind || saved.title !== name)
        throw Error("同一 ID 不能更换基础能力。");
      if (
        saved.version === version &&
        (saved.steps !== JSON.stringify(item.steps) ||
          JSON.stringify(JSON.parse(saved.meta).requires ?? {}) !==
            JSON.stringify(requires))
      )
        throw Error("相同版本内容不同，请提高版本号。");
    }
    const current = list().find((r) => r.id === id);
    if (current) {
      const cmp = compareVersions(version, current.version);
      if (cmp < 0) throw Error("已安装更高版本。");
      if (!cmp) return { message: "已安装相同版本。" };
    }
    const meta = {
      id,
      name,
      description,
      version,
      author: source?.author ?? author,
      kind: item.kind,
      type: "capability",
      requires,
      worlds: supported(value),
      tags: source?.tags ?? [],
    };
    return transaction(() => {
      const previous = active(item.kind, name);
      if (
        preserveLocal &&
        previous &&
        previous.id !== current?.revision &&
        previous.steps !== JSON.stringify(item.steps)
      )
        throw Error("已保留本地修改的基础能力，如需替换请单独安装。");
      const linked =
        previous &&
        !list().some((row) => row.revision === previous.id) &&
        previous.steps === JSON.stringify(item.steps);
      const revision = linked
        ? previous.id
        : publish(
            item.kind,
            name,
            item.steps,
            [],
            [],
            "market",
            previous?.id ?? null,
            snapshots.pointer().epoch,
          );
      if (Object.keys(requires).length)
        db.prepare("INSERT OR REPLACE INTO core_runtimes VALUES(?,?)").run(
          revision,
          JSON.stringify(requires),
        );
      db.prepare("INSERT OR REPLACE INTO core_worlds VALUES(?,?)").run(
        revision,
        JSON.stringify(meta.worlds),
      );
      db.prepare("INSERT INTO market_capabilities VALUES(?,?,?,?)").run(
        revision,
        id,
        version,
        JSON.stringify(meta),
      );
      return {
        message: linked
          ? "已关联当前生效的基础能力。"
          : "已启用「" + name + "」 v" + version + "，已保存基础能力版本。",
      };
    });
  }
  function remove(id) {
    const entry = list().find((r) => r.id === id);
    if (!entry) throw Error("基础补丁已变化，请刷新。");
    return transaction(() => {
      let row = entry;
      while (row) {
        rollback(row.revision);
        row = list().find((r) => r.id === id);
      }
      return { message: "已卸载「" + entry.name + "」，其他能力保持不变。" };
    });
  }
  return { list, has, install, remove };
}
