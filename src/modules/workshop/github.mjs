import { packageTypeMatches, worldDefinition } from "../world/world-pack.mjs";
import { supported } from "../world/dimensions.mjs";
import { menuEntries } from "./menu.mjs";
import { sceneInfo } from "./scene-info.mjs";
import { readAddon, validId, validVersion } from "./registry.mjs";

const officialRepo = "https://github.com/Aquarids/soul-stage-market";
const segment = (s) =>
  typeof s === "string" && /^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(s);
function sourceOf(repo, branch = "main") {
  if (typeof repo !== "string" || typeof branch !== "string")
    throw Error("请填写 GitHub 仓库和分支。");
  const project = repo
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/, "");
  const parts = project.split("/");
  if (
    parts.length !== 2 ||
    !parts.every(segment) ||
    !branch.split("/").every(segment)
  )
    throw Error("仓库格式为 owner/repo，分支默认为 main。");
  return { repo: project, branch };
}
async function fetchFile(fetcher, source, path, timeout) {
  const url =
    "https://raw.githubusercontent.com/" +
    source.repo +
    "/" +
    source.branch +
    "/" +
    path.split("/").map(encodeURIComponent).join("/");
  const response = await fetcher(url, {
    signal: AbortSignal.timeout(timeout),
    redirect: "error",
    cache: "no-store",
  });
  if (!response.ok)
    throw Error("读取 " + path + " 失败（HTTP " + response.status + "）。");
  return response.body;
}
async function request(fetcher, source, path, max) {
  const body = await fetchFile(fetcher, source, path, 15000);
  const chunks = [];
  let n = 0;
  for await (const b of body) {
    n += b.length;
    if (n > max) throw Error("文件超过大小限制。");
    chunks.push(b);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Error(path + " 不是有效的 JSON。");
  }
}
export function packageMetadata(row) {
  const { author, tags, size, scope } = row;
  if (
    author !== undefined &&
    (typeof author !== "string" || !author.trim() || author.length > 80)
  )
    throw Error("作者名格式有误。");
  if (scope !== undefined && !["character", "shared", "world"].includes(scope))
    throw Error("技能作用域无效。");
  if (
    tags !== undefined &&
    (!Array.isArray(tags) ||
      tags.length > 16 ||
      tags.some((t) => typeof t !== "string" || !t.trim() || t.length > 40))
  )
    throw Error("标签格式有误。");
  return {
    ...(row.requires ? { requires: row.requires } : {}),
    ...(row.variants ? { variants: row.variants } : {}),
    ...(row.worldId ? { worldId: row.worldId } : {}),
    ...(row.type === "world" ? { world: worldDefinition(row) } : {}),
    ...(row.characterId ? { characterId: row.characterId } : {}),
    ...(row.rigId ? { rigId: row.rigId } : {}),
    ...(row.renderer ? { renderer: row.renderer } : {}),
    ...(row.worlds !== undefined ? { worlds: supported(row) } : {}),
    ...(row.menu !== undefined ? { menu: menuEntries(row.menu) } : {}),
    ...(author ? { author: author.trim() } : {}),
    ...(tags ? { tags } : {}),
    ...(scope ? { scope } : {}),
    ...(Number.isSafeInteger(size) && size > 0 ? { size } : {}),
  };
}
export function githubCatalog(db, fetcher = fetch) {
  let temporary;
  db?.exec(
    "CREATE TABLE IF NOT EXISTS workshop_source(singleton INTEGER PRIMARY KEY CHECK(singleton=1), catalog TEXT NOT NULL)",
  );
  function read() {
    if (temporary) return temporary;
    const data = db?.prepare("SELECT catalog FROM workshop_source").get();
    return data
      ? JSON.parse(data.catalog)
      : { repo: officialRepo, branch: "main", items: [] };
  }
  let generation = 0;
  function resolve(id, version, updated) {
    const source = read(),
      item = source.items.find((s) => s.id === id);
    if (!item || item.version !== version || source.updated !== updated)
      throw Error("目录已变更，请刷新后重试。");
    return { source, item };
  }
  return {
    read,
    clear() {
      generation++;
      temporary = undefined;
      db?.exec("DELETE FROM workshop_source");
      return read();
    },
    async refresh(repo = officialRepo, branch) {
      const source = sourceOf(repo, branch),
        token = ++generation;
      const body = await request(fetcher, source, "catalog.json", 1024 * 1024);
      if (body?.format !== "SoulStage/catalog/1" || !Array.isArray(body.items))
        throw Error("目录格式不正确，请检查仓库根目录的 catalog.json。");
      const seen = new Set();
      const official =
        source.repo.toLowerCase() === "aquarids/soul-stage-market" &&
        source.branch === "main";
      const rows =
        official && Array.isArray(body.runtimes)
          ? [...body.items, ...body.runtimes]
          : body.items;
      const items = rows.map((row) => {
        const {
          id,
          name,
          description = "",
          version,
          path,
          type = "skill",
        } = row ?? {};
        const paths = Array.isArray(path) ? path : [path];
        if (
          !validId(id) ||
          !packageTypeMatches(id, type) ||
          (["scene", "story"].includes(type) &&
            !packageTypeMatches(row.worldId, "world")) ||
          !validVersion(version) ||
          typeof name !== "string" ||
          !name.trim() ||
          typeof description !== "string" ||
          ![
            "skill",
            "asset",
            "scene",
            "world",
            "story",
            "character",
            "skin",
            "outfit",
            "accessory",
            "collection",
            "capability",
            "runtime",
          ].includes(type) ||
          (type === "runtime" &&
            (!official ||
              !id.startsWith("soulstage.runtime.") ||
              typeof path !== "string" ||
              !path.endsWith(".runtime.json"))) ||
          (type === "capability" &&
            (typeof row.kind !== "string" ||
              typeof path !== "string" ||
              !path.endsWith(".capability.json"))) ||
          !paths.length ||
          paths.length > 64 ||
          paths.some(
            (p) => typeof p !== "string" || !p.split("/").every(segment),
          ) ||
          (["skill", "asset"].includes(type) &&
            (typeof path !== "string" || !path.endsWith(".addon.json")))
        )
          throw Error("目录中有无效的类型、ID、版本或文件路径。");
        if (seen.has(id)) throw Error("目录中 ID 重复：" + id);
        seen.add(id);
        return {
          id,
          name,
          description,
          version,
          path,
          type,
          ...packageMetadata(row),
          ...(["skill", "asset"].includes(type)
            ? {
                packageName: path
                  .split("/")
                  .at(-1)
                  .slice(0, -".addon.json".length),
              }
            : {}),
          ...(type === "capability" ? { kind: row.kind } : {}),
          ...(type === "scene" && row.scene
            ? { scene: sceneInfo(row.scene) }
            : {}),
        };
      });
      if (token !== generation) throw Error("目录来源已变更，请刷新。");
      const catalog = { ...source, items, updated: Date.now() };
      if (!db) temporary = catalog;
      else
        db.prepare("INSERT OR REPLACE INTO workshop_source VALUES(1,?)").run(
          JSON.stringify(catalog),
        );
      return catalog;
    },
    asset(id, version, updated) {
      const { source, item } = resolve(id, version, updated);
      if (
        ![
          "character",
          "outfit",
          "accessory",
          "collection",
          "skin",
          "scene",
          "world",
          "story",
        ].includes(item.type)
      )
        throw Error("请选择世界、故事、角色或场景。");
      async function* parts() {
        for (const path of [item.path].flat()) {
          yield* await fetchFile(fetcher, source, path, 180000);
        }
        resolve(id, version, updated);
      }
      return { item, stream: parts() };
    },
    async capability(id, version, updated) {
      const { source, item } = resolve(id, version, updated);
      if (item.type !== "capability") throw Error("请选择基础能力。");
      const value = await request(fetcher, source, item.path, 2097152);
      resolve(id, version, updated);
      return { item, value };
    },
    async download(id, version, updated) {
      const { source, item } = resolve(id, version, updated);
      if (item.type && !["asset", "skill"].includes(item.type))
        throw Error("请选择功能。");
      const pkg = readAddon(await request(fetcher, source, item.path, 65536));
      resolve(id, version, updated);
      if (
        (pkg.entry === "asset") !== (item.type === "asset") ||
        (item.worlds &&
          JSON.stringify(supported(pkg)) !== JSON.stringify(item.worlds)) ||
        pkg.id !== id ||
        pkg.version !== version ||
        pkg.name !== item.name
      )
        throw Error("功能包与目录中的 ID、版本或名称不一致。");
      return pkg;
    },
  };
}
