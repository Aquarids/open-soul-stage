import { isRuntime } from "../../src/modules/runtimes/requirements.mjs";
import {
  preparePackage,
  runtimeStatus,
} from "../../src/modules/runtimes/service.mjs";
import { supported } from "../../src/modules/world/dimensions.mjs";
import { installResource, syncOfficial } from "./official.mjs";
import { platformList } from "../../src/modules/workshop/discovery.mjs";

import {
  githubCatalog,
  packageMetadata,
} from "../../src/modules/workshop/github.mjs";
import {
  compareVersions,
  readAddon,
} from "../../src/modules/workshop/registry.mjs";

export function workshopApi(growth, db, fetcher, resources) {
  const library = resources.library;
  const catalog = githubCatalog(db, fetcher);
  const author = growth.author;
  const syncing = new Map();

  const metadata = db.prepare(
    "SELECT metadata FROM workshop_metadata WHERE id=? AND version=?",
  );
  function localMeta(m, type, body) {
    if (!m) return;
    if (
      !m.author ||
      (body &&
        m.worlds &&
        JSON.stringify(supported(m)) !== JSON.stringify(supported(body))) ||
      m.type !== type ||
      typeof m.description !== "string" ||
      m.description.length > 300 ||
      (body && ["id", "version", "name"].some((k) => m[k] !== body[k]))
    )
      throw Error("清单与本地包不一致。");
    return {
      id: m.id,
      name: m.name,
      version: m.version,
      description: m.description,
      type,
      kind: m.kind,
      path: m.path,
      ...packageMetadata(m),
    };
  }
  function remember(item) {
    if (!item) return;
    const { author, tags, description, scope, size, menu } = item;
    const packageName =
      typeof item.path === "string"
        ? item.path
            .split("/")
            .at(-1)
            .match(/^([a-z][a-z0-9-]*)\.addon\.json$/)?.[1]
        : undefined;
    db.prepare("INSERT OR REPLACE INTO workshop_metadata VALUES(?,?,?)").run(
      item.id,
      item.version,
      JSON.stringify({
        author,
        tags,
        description,
        scope,
        size,
        packageName,
        menu,
      }),
    );
  }
  function describe(row) {
    const meta = JSON.parse(
      metadata.get(row.id, row.version)?.metadata ?? "{}",
    );
    return {
      ...row,
      author: meta.author,
      menu: meta.menu ?? row.menu,
      tags: meta.tags,
      packageName: meta.packageName,
      size: meta.size,
      description: row.description || meta.description,
    };
  }
  return async (req, res, next) => {
    const url = new URL(req.url, "http://localhost");
    if (
      ![
        "/api/workshop",
        "/api/workshop/official",
        "/api/workshop/runtime",
        "/api/workshop/export",
        "/api/workshop/catalog",
        "/api/workshop/capability",
        "/api/workshop/download",
        "/api/workshop/config",
        "/api/workshop/develop",
        "/api/workshop/assets",
        "/api/workshop/upload",
        "/api/workshop/share",
        "/api/workshop/preview",
      ].includes(url.pathname)
    )
      return next();
    const send = (status, data) => {
      res.writeHead(status, {
        "content-type": "application/json",
        "cache-control": "no-store",
      });
      return res.end(JSON.stringify(data));
    };
    const programs = () =>
      growth
        .history()
        .versions.filter(
          (v) =>
            v.status === "active" && ["skill", "workflow"].includes(v.kind),
        );
    if (req.method === "GET" && url.pathname === "/api/workshop") {
      const resources = library?.info();
      return send(200, {
        runtimes: runtimeStatus(),
        installed: growth.workshop.info().installed.map(describe),
        patches: growth.market.list(),
        trials: author.history(),
        canDevelop: growth.canEvolve(),
        platform: platformList(),
        ...resources,
        outfits: resources?.outfits ?? [],
        assets: resources?.assets.map(describe) ?? [],
        catalog: catalog.read(),
        learned: programs().map(({ id, title, kind }) => ({ id, title, kind })),
      });
    }
    if (req.method === "GET" && url.pathname === "/api/workshop/preview") {
      const row = resources.store.db
        .prepare("select mime,image from locations where owner=? and id=?")
        .get(resources.worlds.id(), url.searchParams.get("location"));
      if (!row) return send(404, {});
      res.writeHead(200, {
        "Content-Type": row.mime,
        "Cache-Control": "private, no-store",
      });
      return res.end(row.image);
    }
    if (req.method === "GET" && url.pathname === "/api/workshop/share") {
      try {
        return await library.share(url.searchParams, res);
      } catch (e) {
        if (res.headersSent) return res.destroy();
        return send(400, {
          error: "无法导出，请检查 ID、版本以及角色形象或场景。",
        });
      }
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, {});
    try {
      if (url.pathname === "/api/workshop/upload") {
        const raw = req.headers["x-soulstage-package"];
        const manifest = raw ? JSON.parse(decodeURIComponent(raw)) : undefined;
        const meta = localMeta(manifest, manifest?.type);
        const result = await library.install(req, meta);
        remember(meta);
        return send(200, result);
      }
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (
          body.length >
          (["/api/workshop", "/api/workshop/capability"].includes(url.pathname)
            ? 2097152
            : 65536)
        )
          return send(413, { error: "功能包超过 64 KB。" });
      }
      const action = JSON.parse(body);
      if (url.pathname === "/api/workshop/runtime") {
        await preparePackage(action.id, action.version);
        return send(200, { runtimes: runtimeStatus() });
      }
      if (url.pathname === "/api/workshop/official") {
        const kind = action.type;
        if (!syncing.has(kind))
          syncing.set(
            kind,
            syncOfficial(kind, growth, remember, fetcher, library).finally(() =>
              syncing.delete(kind),
            ),
          );
        return send(200, await syncing.get(kind));
      }
      if (url.pathname === "/api/workshop/capability") {
        if (action.remove) return send(200, growth.market.remove(action.id));
        if (action.module)
          return send(
            200,
            growth.market.install(
              action.module,
              localMeta(action.manifest, "capability", action.module),
            ),
          );
        const { item, value } = await catalog.capability(
          action.id,
          action.version,
          action.updated,
        );
        return send(200, growth.market.install(value, item));
      }
      if (url.pathname === "/api/workshop/develop")
        return send(200, await author.develop(action));
      if (url.pathname === "/api/workshop/assets") {
        if (action.install) {
          const { item } = catalog.asset(
            action.id,
            action.version,
            action.updated,
          );
          const installed = await installResource(
            catalog,
            library,
            remember,
            item,
            action.updated,
          );
          return send(200, installed);
        }
        return send(200, await library.use(action));
      }
      if (url.pathname === "/api/workshop/catalog")
        return send(
          200,
          action.clear
            ? catalog.clear()
            : await catalog.refresh(action.repo, action.branch),
        );
      if (url.pathname === "/api/workshop/download")
        return send(
          200,
          await catalog.download(action.id, action.version, action.updated),
        );
      if (url.pathname === "/api/workshop/config")
        return send(200, growth.workshop.config(action.id, action.value));
      if (url.pathname === "/api/workshop/export") {
        if (action.source) {
          const program = programs().find((s) => s.id === action.source);
          if (!program) throw Error("该技能版本已变化，请刷新。");
          return send(
            200,
            readAddon({
              format: "SoulStage/addon/1",
              id: action.id,
              version: action.version,
              name: program.title,
              entry: program.kind,
              steps: program.steps,
              description: action.description,
            }),
          );
        }
        const item = growth.workshop
          .list()
          .find((i) => i.module.id === action.id);
        if (!item) throw Error("未找到已安装的功能。");
        return send(200, item.module);
      }
      const local =
        action.module &&
        localMeta(
          action.manifest,
          action.module.entry === "asset" ? "asset" : "skill",
          action.module,
        );
      const deps = [];
      const labels = [];
      const activity = ["activity", "display"].includes(action.module?.entry)
        ? readAddon(action.module)
        : null;
      if (activity) {
        const source = catalog.read();
        const installed = growth.workshop.info().installed;
        for (const [id, min] of Object.entries(activity.requires)) {
          if (isRuntime(id)) continue;
          const known = installed.find((m) => m.id === id);
          if (known && compareVersions(known.version, min) >= 0) continue;
          const supplied = action.assets?.find((a) => a.id === id);
          if (supplied) {
            deps.push(readAddon(supplied));
            continue;
          }
          const info =
            source.updated === action.origin &&
            source.items.find((row) => row.id === id && row.type === "asset");
          if (!info || compareVersions(info.version, min) < 0)
            throw Error(
              "请先安装素材 " + id + " v" + min + " 或同时选择两个包。",
            );
          deps.push(await catalog.download(id, info.version, action.origin));
          labels.push(info);
        }
      }
      const changed = activity
        ? growth.installWithAssets(activity, deps)
        : growth.configureAddon(action);
      for (const label of labels) remember(label);
      remember(local);
      if (action.module && action.origin !== undefined) {
        const source = catalog.read();
        if (source.updated === action.origin)
          remember(
            source.items.find(
              (i) =>
                ["asset", "skill"].includes(i.type) &&
                i.id === action.module.id &&
                i.version === action.module.version,
            ),
          );
      }
      return send(200, changed);
    } catch (e) {
      if (e.name === "TimeoutError" || e.message === "fetch failed")
        return send(502, { error: "连接 GitHub 失败，请检查网络或稍后重试。" });
      return send(400, {
        error:
          e instanceof SyntaxError
            ? "无法读取功能包。"
            : /[\u4e00-\u9fff]/.test(e.message)
              ? e.message
              : "包格式或内容无效。请使用创意工坊导出的文件。",
      });
    }
  };
}
