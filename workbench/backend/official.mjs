import { isRuntime } from "../../src/modules/runtimes/requirements.mjs";
import { githubCatalog } from "../../src/modules/workshop/github.mjs";
import {
  compareVersions,
  validVersion,
} from "../../src/modules/workshop/registry.mjs";

const resources = [
  "world",
  "story",
  "scene",
  "character",
  "skin",
  "outfit",
  "accessory",
  "collection",
];
const isOfficial = (m) =>
  m.author === "soul stage" && m.id.startsWith("soulstage." + m.type + ".");

export async function installResource(
  source,
  library,
  remember,
  item,
  updated,
  report,
) {
  const prior = library.find(item.id);
  const installed = prior && JSON.parse(prior.meta);
  const cmp = installed ? compareVersions(item.version, installed.version) : 1;
  if (cmp < 0) {
    report?.(item, "skipped", "已保留本地更高版本");
    return { message: "已保留本地更高版本。" };
  }
  const town = item.type === "scene" && item.scene?.kind === "town";
  if (
    ["story", "world", "collection"].includes(item.type) ||
    (town && item.requires)
  ) {
    if (
      !item.requires ||
      (item.type === "story" && !item.requires[item.worldId])
    )
      throw Error("资源缺少必要依赖。");
    const { items } = source.read();
    for (const [id, min] of Object.entries(item.requires)) {
      const dep = items.find((v) => v.id === id);
      if (
        (item.type === "story" || town) &&
        dep?.type === "asset" &&
        id !== item.worldId
      ) {
        if (
          (report && !isOfficial(dep)) ||
          compareVersions(dep.version, min) < 0
        )
          throw Error("缺少匹配的场景或故事素材 " + id);
        const status = await library.installMaterial(
          source,
          dep,
          updated,
          min,
          town ? "npc" : "fireworks",
        );
        remember(dep);
        report?.(dep, status, dep.name);
        continue;
      }
      if (
        town ||
        !dep ||
        (report && !isOfficial(dep)) ||
        (item.type === "story"
          ? id === item.worldId
            ? dep.type !== "world"
            : dep.type !== "scene" || dep.worldId !== item.worldId
          : item.type === "world"
            ? dep.type !== "scene" || dep.worldId !== item.id
            : !["character", "outfit", "accessory", "skin"].includes(
                dep.type,
              ) || dep.characterId !== item.characterId) ||
        compareVersions(dep.version, min) < 0
      )
        throw Error("缺少匹配的依赖 " + id);
      await installResource(source, library, remember, dep, updated, report);
    }
  }
  if (!cmp) {
    report?.(item, "current");
    return { message: "「" + item.name + "」及所需资源已安装。" };
  }
  const part = source.asset(item.id, item.version, updated);
  const result = await library.install(part.stream, item);
  remember(item);
  report?.(item, prior ? "updated" : "installed");
  return result;
}

export async function syncOfficial(
  kind,
  growth,
  remember,
  fetcher = fetch,
  library,
) {
  if (![...resources, "skill", "asset", "capability"].includes(kind))
    throw Error("请选择有效的市场分类。");
  const source = githubCatalog(null, fetcher);
  const catalog = await source.refresh();
  const official = catalog.items.filter(isOfficial);
  const byId = new Map(official.map((m) => [m.id, m]));
  const results = new Map();
  const installed = () =>
    new Map(
      (kind === "capability"
        ? growth.market.list()
        : growth.workshop.info().installed
      ).map((m) => [m.id, m]),
    );
  const prior = installed();
  const message = (e) =>
    /[\u4e00-\u9fff]/.test(e.message) ? e.message : "获取或校验失败，请重试。";
  function record(item, status, reason) {
    results.set(item.id, {
      id: item.id,
      name: item.name,
      type: item.type,
      status,
      reason,
    });
  }
  async function apply(item, ancestors = []) {
    if (ancestors.includes(item.id)) throw Error("依赖形成循环：" + item.name);
    if (results.has(item.id)) return;
    if (resources.includes(kind)) {
      try {
        await installResource(
          source,
          library,
          remember,
          item,
          catalog.updated,
          record,
        );
      } catch (error) {
        record(item, "failed", message(error));
      }
      return;
    }
    const old = prior.get(item.id);
    const newer = old && compareVersions(old.version, item.version) > 0;
    if (newer || old?.source) {
      record(
        item,
        "skipped",
        newer ? "已保留本地更高版本" : "已保留自主学习版本",
      );
      return;
    }
    const changed = !old || old.version !== item.version;
    try {
      if (kind === "skill" || kind === "asset") {
        const module = changed
          ? await source.download(item.id, item.version, catalog.updated)
          : null;
        const deps = module?.requires ?? item.requires ?? {};
        for (const [id, version] of Object.entries(deps)) {
          if (isRuntime(id)) continue;
          const dep = byId.get(id);
          if (
            !dep ||
            !["asset", "skill"].includes(dep.type) ||
            !validVersion(version)
          )
            throw Error("缺少匹配的官方依赖 " + id);
          await apply(dep, [...ancestors, item.id]);
          const ready = installed().get(id);
          if (!ready || compareVersions(ready.version, version) < 0)
            throw Error("未能安装依赖 " + dep.name + " v" + version);
        }
        if (module) {
          growth.configureAddon({ module });
          remember(item);
        }
      } else if (changed) {
        const { value } = await source.capability(
          item.id,
          item.version,
          catalog.updated,
        );
        growth.market.install(value, item, { preserveLocal: true });
      }
      record(item, changed ? (old ? "updated" : "installed") : "current");
    } catch (error) {
      record(item, "failed", message(error));
    }
  }
  for (const item of official.filter((m) => m.type === kind)) await apply(item);
  const items = [...results.values()];
  if (!items.length) throw Error("目录中暂无对应的官方包。");
  return { source: "GitHub 官方仓库", items };
}
