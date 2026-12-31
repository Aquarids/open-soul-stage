import {
  checkPlatform,
  initialPackageVersion,
  packageRevision,
  validVersion,
  compareVersions,
} from "../../version.mjs";
export { validVersion, compareVersions };
import { isRuntime, runtimeList } from "../runtimes/requirements.mjs";
import { prepare } from "../runtimes/service.mjs";
import { packageTypeMatches, idPattern } from "../world/world-pack.mjs";
import { liveAdapter } from "../live/adapter.mjs";
import { npcAsset } from "../world/npc-assets.mjs";
import { supported } from "../world/dimensions.mjs";
import { menuEntries, menuRegistry } from "./menu.mjs";
import { interactionSessions, activitySkill } from "./sessions.mjs";
import { landlordSpec } from "./landlord.mjs";
import { assetSpec, activitySpec } from "./activity.mjs";
import { runtime } from "./runtime.mjs";
import { extensionSpec } from "./extension.mjs";
import { createHash } from "node:crypto";
import { validate, execute, inputs } from "../growth/program.mjs";
import { moduleSettings, configObject, expand } from "./context.mjs";
import { runCode, validateCode } from "../growth/javascript.mjs";
import { runWorkflow, workflow } from "../growth/workflow.mjs";

const nativeEntries = {
  "soulstage.skill.singing": "sing",
  "soulstage.skill.soundtrack": "compose",
  "soulstage.skill.video": "watch_video",
};
const format = "SoulStage/addon/1";
export const validId = (id) =>
  typeof id === "string" && id.length <= 96 && idPattern.test(id);
const loaders = {
  sing: async () => (await import("../../skills/conversation/sing.mjs")).sing,
  compose: async () =>
    (await import("../../skills/conversation/compose.mjs")).compose,
  watch_video: async () =>
    (await import("../../skills/conversation/watch-video.mjs")).watchVideo,
};
function check(value, message) {
  if (!value) throw Error(message);
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  return value;
}
export function readAddon(input) {
  const {
    id,
    version,
    name,
    entry,
    description = "",
    requires = {},
    steps,
  } = input ?? {};
  check(
    input?.format === format &&
      packageTypeMatches(id, entry === "asset" ? "asset" : "skill"),
    "请选择有效的附加功能包，ID 应包含作者、类型和名称。",
  );
  checkPlatform(input.minPlatform);
  check(validVersion(version), "版本号应为三段数字，例如 0.1.0。");
  check(
    typeof name === "string" &&
      name.trim() &&
      name.length <= 80 &&
      typeof description === "string" &&
      description.length <= 300,
    "请检查名称和说明。",
  );
  check(
    requires &&
      typeof requires === "object" &&
      !Array.isArray(requires) &&
      Object.keys(requires).length <= 16,
    "依赖列表无效。",
  );
  for (const [key, v] of Object.entries(requires))
    check(
      key !== id && idPattern.test(key) && validVersion(v),
      "依赖 ID 或最低版本无效。",
    );
  runtimeList(requires);
  const spec = {
    format,
    id,
    version,
    name: name.trim(),
    description,
    entry,
    ...(input.minPlatform ? { minPlatform: input.minPlatform } : {}),
    ...(input.worlds !== undefined ? { worlds: supported(input) } : {}),
    requires: { ...requires },
    ...(input.menu !== undefined ? { menu: menuEntries(input.menu) } : {}),
  };
  if (entry === "asset")
    check(supported(spec).length === 1, "素材只属于一个世界");
  if (entry === "live_adapter") {
    return canonical({ ...spec, scope: "world", adapter: liveAdapter(input) });
  }
  if (!Object.hasOwn(nativeEntries, id)) {
    if (entry === "asset" && input.layout === "npc")
      return npcAsset(spec, input);
    if (entry === "asset" && input.layout === "fireworks") {
      const { period, palette, shells } = input.theme ?? {};
      check(
        !input.body &&
          !Object.keys(requires).length &&
          supported(spec)[0] === "3d",
        "烟花素材只适用于三维世界",
      );
      check(
        Array.isArray(palette) &&
          palette.length > 0 &&
          palette.length <= 16 &&
          palette.every(
            (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v),
          ),
        "烟花配色无效",
      );
      check(
        Number.isFinite(period) &&
          period >= 2 &&
          period <= 120 &&
          Array.isArray(shells) &&
          shells.length > 0 &&
          shells.length <= 32 &&
          shells.every((row) => {
            if (
              !Array.isArray(row) ||
              row.length !== 7 ||
              !row.slice(0, 6).every(Number.isFinite)
            )
              return false;
            const [t, x, y, z, r, index, style] = row;
            return (
              t >= 0 &&
              t < period &&
              Math.abs(x) <= 50 &&
              Math.abs(z) <= 50 &&
              y > 0 &&
              y <= 50 &&
              r > 0 &&
              r <= 12 &&
              Number.isInteger(index) &&
              !!palette[index] &&
              ["peony", "willow", "ring"].includes(style)
            );
          }),
        "烟花轨迹或绽放方式无效",
      );
      return canonical({
        ...spec,
        layout: input.layout,
        theme: { period, palette, shells },
      });
    }
    if (entry === "asset" && input.layout === "screen") {
      check(
        !Object.keys(requires).length && !input.body,
        "屏幕素材不能包含代码或依赖",
      );
      const theme = {};
      for (const key of [
        "frame",
        "edge",
        "surface",
        "ink",
        "accent",
        "muted",
      ]) {
        const color = input.theme?.[key];
        check(
          typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color),
          "请补齐屏幕素材色板",
        );
        theme[key] = color;
      }
      check(["round", "square"].includes(input.shape), "缺少屏幕边框样式");
      return canonical({
        ...spec,
        layout: "screen",
        shape: input.shape,
        theme,
      });
    }
    if (entry === "camera") {
      const { shots, lead, pairRange } = input;
      const frame = (v) =>
        Array.isArray(v) &&
        v.length === 4 &&
        v.every(Number.isFinite) &&
        v[0] >= 3 &&
        v[0] <= 16 &&
        Math.abs(v[1]) <= 0.55 &&
        v[2] >= 0.08 &&
        v[2] <= 0.56 &&
        Math.abs(v[3]) <= 0.4;
      check(
        input.scope === "world" &&
          spec.worlds?.length === 1 &&
          spec.worlds[0] === "3d" &&
          !input.body &&
          !steps &&
          !input.menu &&
          !Object.keys(requires).length,
        "运镜只支持三维世界的镜头参数。",
      );
      check(
        Number.isFinite(lead) &&
          lead >= 0 &&
          lead <= 1 &&
          Number.isFinite(pairRange) &&
          pairRange >= 1 &&
          pairRange <= 5,
        "请检查运镜前置距离与双人取景范围。",
      );
      const tracks = {};
      for (const name of ["idle", "walk", "speech", "pair", "action", "rest"]) {
        const { from, to, seconds } = shots?.[name] ?? {};
        check(
          frame(from) &&
            frame(to) &&
            Number.isFinite(seconds) &&
            seconds >= 3 &&
            seconds <= 90,
          "请检查运镜轨迹 " + name,
        );
        tracks[name] = { from, to, seconds };
      }
      return canonical({
        ...spec,
        scope: "world",
        shots: tracks,
        lead,
        pairRange,
      });
    }
    if (entry === "publication") {
      const { scope, sections, accent, highlights } = input;
      const sources =
        scope === "world"
          ? ["environment", "speech", "exchange", "action"]
          : ["speech", "exchange", "action", "work", "plan", "contact"];
      check(
        ["world", "character"].includes(scope) &&
          !input.body &&
          !input.steps &&
          !input.menu,
        "刊物只能声明版面与数据范围。",
      );
      check(
        Array.isArray(sections) &&
          sections.length &&
          sections.every((v) => sources.includes(v)) &&
          new Set(sections).size === sections.length,
        "刊物栏目不符合可见范围。",
      );
      check(
        typeof accent === "string" &&
          /^#[0-9a-f]{6}$/i.test(accent) &&
          Number.isInteger(highlights) &&
          highlights >= 3 &&
          highlights <= 10,
        "请检查刊物配色和条目数量。",
      );
      if (input.writer !== undefined)
        check(
          input.writer === (scope === "world" ? "management" : "soul"),
          "撰稿模型与刊物范围不符。",
        );
      return canonical({
        ...spec,
        scope,
        sections,
        accent,
        highlights,
        ...(input.writer ? { writer: input.writer } : {}),
      });
    }
    if (entry === "display") {
      const { asset, channels } = input;
      check(
        typeof asset === "string" &&
          Object.hasOwn(requires, asset) &&
          Object.keys(requires).filter((k) => !isRuntime(k)).length === 1,
        "请声明屏幕素材依赖",
      );
      check(
        Array.isArray(channels) &&
          channels.length &&
          channels.every((v) => ["search", "video", "reading"].includes(v)),
        "请选择屏幕显示的活动",
      );
      return canonical({ ...spec, asset, channels: [...new Set(channels)] });
    }
  }
  if (
    !Object.hasOwn(nativeEntries, id) &&
    ["activity", "asset"].includes(entry)
  ) {
    if (entry === "asset")
      check(!Object.keys(requires).length, "素材包不能包含可执行依赖");
    return canonical({
      ...spec,
      ...(input.layout === "landlord"
        ? landlordSpec(input)
        : entry === "asset"
          ? assetSpec(input)
          : activitySpec(input)),
    });
  }
  if (entry === "extension" && !Object.hasOwn(nativeEntries, id)) {
    if (input.defaults !== undefined)
      spec.defaults = configObject(input.defaults);
    return canonical({ ...spec, ...extensionSpec(input) });
  }
  if (Object.hasOwn(nativeEntries, id)) {
    check(
      entry === nativeEntries[id] &&
        !steps &&
        Object.keys(requires).every(isRuntime),
      "该包只能使用对应的平台接口。",
    );
  } else {
    check(
      ["skill", "workflow"].includes(entry),
      "不能替换基础能力或加载未授权的模块。",
    );
    check(Array.isArray(steps), "缺少可执行步骤。");
    if (input.defaults !== undefined)
      spec.defaults = configObject(input.defaults);
    check(
      steps.length <= 20 && JSON.stringify(steps).length <= 6500,
      "功能步骤过多或过长。",
    );
    spec.steps =
      entry === "workflow"
        ? workflow(steps, true)
        : steps[0]?.op === "js"
          ? validateCode(entry, steps, undefined, {
              config: spec.defaults ?? {},
              general: {},
              query: "",
            })
          : validate(
              entry,
              [],
              steps.map((step, index) => ({ op: "insert", index, step })),
            );
    if (spec.steps.some((s) => s.op === "video"))
      spec.requires["soulstage.skill.video"] ??= initialPackageVersion;
  }
  return canonical(spec);
}
function order(list) {
  const all = new Map(list.map((x) => [x.module.id, x])),
    visiting = new Set(),
    done = new Set(),
    out = [];
  check(
    all.size === list.length && all.size <= 4096,
    "功能包存在重复 ID 或超出 4096 项上限。",
  );
  function visit(item) {
    const { id, name, requires } = item.module;
    if (done.has(id)) return;
    check(!visiting.has(id), "功能之间存在循环依赖。");
    visiting.add(id);
    for (const [key, min] of Object.entries(requires)) {
      if (isRuntime(key)) continue;
      const dep = all.get(key);
      check(
        dep &&
          compareVersions(dep.module.version, min) >= 0 &&
          (!item.enabled || dep.enabled),
        name +
          " 需要 " +
          key +
          " v" +
          min +
          " 或更高版本，请先安装并启用依赖。",
      );
      if (item.module.entry === "display")
        check(
          dep.module.entry === "asset" && dep.module.layout === "screen",
          "显示功能需要屏幕素材",
        );
      if (item.module.entry === "activity" && key === item.module.asset)
        check(
          dep.module.entry === "asset" &&
            dep.module.layout !== "screen" &&
            (item.module.layout === "landlord") ===
              (dep.module.layout === "landlord"),
          "互动需要对应的素材包",
        );
      check(
        supported(item.module).every((mode) =>
          supported(dep.module).includes(mode),
        ),
        "依赖与技能支持的世界不匹配",
      );
      visit(dep);
    }
    visiting.delete(id);
    done.add(id);
    out.push(item);
  }
  for (const item of list) visit(item);
  return out;
}
export function workshop(db, ready = () => true, options = {}) {
  const settings = moduleSettings(db, options);
  db.exec(`CREATE TABLE IF NOT EXISTS addon_packages(id TEXT,version TEXT,body TEXT NOT NULL,PRIMARY KEY(id,version));
 CREATE TABLE IF NOT EXISTS addon_lists(snapshot INTEGER PRIMARY KEY,items TEXT NOT NULL)`);
  const read = db.prepare(
    "SELECT body FROM addon_packages WHERE id=? AND version=?",
  );
  const add = db.prepare("INSERT INTO addon_packages VALUES(?,?,?)");
  const state = db.prepare("SELECT items FROM addon_lists WHERE snapshot=?");
  const write = db.prepare("INSERT OR REPLACE INTO addon_lists VALUES(?,?)");
  let revision, cache;
  function list() {
    const row = state.get(-1);
    if (!row) return [];
    if (revision === row.items) return cache.map((i) => ({ ...i }));
    revision = row.items;
    cache = JSON.parse(row.items).map(({ id, version, enabled, source }) => ({
      ...(source ? { source } : {}),
      module: JSON.parse(read.get(id, version).body),
      enabled,
    }));
    return cache.map((i) => ({ ...i }));
  }
  function store(items) {
    const sorted = order(items);
    for (const { module: m } of sorted) {
      check(!options.assetExists?.(m.id), "该 ID 已被角色或场景使用。");
      const known = read.get(m.id, m.version),
        body = JSON.stringify(m);
      const other = db
        .prepare("SELECT body FROM addon_packages WHERE id=? LIMIT 1")
        .get(m.id);
      if (other)
        check(
          JSON.parse(other.body).entry === m.entry,
          "同一 ID 不能更换模块类型。",
        );
      if (known)
        check(known.body === body, m.id + " 同版本内容不同，请提高版本号。");
      else add.run(m.id, m.version, body);
    }
    write.run(
      -1,
      JSON.stringify(
        sorted.map(({ module: m, enabled, source }) => ({
          source,
          id: m.id,
          version: m.version,
          enabled,
        })),
      ),
    );
  }
  if (!state.get(-1)) store([]);
  function activeList() {
    const available = new Set();
    return list().map(({ module: m, enabled, source }) => {
      const needs = new Set();
      if (m.entry === "watch_video") needs.add("video");
      if (["sing", "compose"].includes(m.entry)) needs.add("music");
      for (const step of m.steps ?? []) {
        if (step.op === "search") needs.add("management");
        if (step.op === "llm") needs.add(step.model);
      }
      const need = [...needs].find((n) => !ready(n)) ?? [...needs][0] ?? null;
      const missing = Object.keys(m.requires).find(
        (k) => !isRuntime(k) && !available.has(k),
      );
      const reason = !enabled
        ? "已停用"
        : options.allowed?.(m.id) === false
          ? "当前世界不支持"
          : missing
            ? "依赖不可用：" + missing
            : need && !ready(need)
              ? {
                  music: "待配置配乐与歌声",
                  video: "待配置角色视频或视觉",
                  management: "待配置管理模型",
                  soul: "待配置对话模型",
                }[need]
              : "";
      if (!reason) available.add(m.id);
      return {
        ...m,
        enabled,
        reason,
        need,
        active: !reason,
        builtin: Object.hasOwn(loaders, m.entry),
        source,
      };
    });
  }
  function change(action) {
    let items = list();
    if (action.module) {
      const m = readAddon(action.module),
        prior = items.find((x) => x.module.id === m.id);
      if (prior) {
        const cmp = compareVersions(m.version, prior.module.version);
        check(cmp >= 0, "已安装更新版本，不能直接降级。");
        if (!cmp) {
          check(
            JSON.stringify(prior.module) === JSON.stringify(m),
            "同 ID 同版本的内容不同，请提高版本号。",
          );
          return null;
        }
        check(prior.module.entry === m.entry, "同一 ID 不能更换模块类型。");
        if (m.entry === "extension")
          db.prepare("INSERT OR REPLACE INTO addon_previous VALUES(?,?)").run(
            m.id,
            prior.module.version,
          );
        prior.module = m;
        delete prior.source;
      } else items.push({ module: m, enabled: true });
      store(items);
      return (prior ? "升级" : "安装") + m.name + " v" + m.version;
    }
    const target = items.find((i) => i.module.id === action.id);
    check(target, "未找到该附加功能。");
    if (action.remove === true) items = items.filter((i) => i !== target);
    else {
      check(typeof action.enabled === "boolean", "操作无效。");
      if (target.enabled === action.enabled) return null;
      target.enabled = action.enabled;
    }
    store(items);
    if (target.module.entry === "extension") engine.pause(action.id);
    if (action.remove)
      db.prepare("DELETE FROM addon_previous WHERE id=?").run(action.id);
    return (
      (action.remove ? "卸载" : action.enabled ? "启用" : "停用") +
      target.module.name
    );
  }
  function bindLearned(rows) {
    const items = list();
    const previous = new Map(
      items.filter((i) => i.source).map((i) => [i.module.id, i]),
    );
    const next = items.filter((i) => !i.source);
    for (const row of rows) {
      const id =
        items.find((i) => i.source === row.id)?.module.id ??
        "learned." +
          row.kind +
          "-" +
          createHash("sha256").update(row.title).digest("hex").slice(0, 20);
      const old = previous.get(id);
      if (old?.source === row.id) {
        next.push(old);
        continue;
      }
      const module = readAddon({
        format,
        id,
        version: packageRevision(row.revision),
        name: row.title,
        entry: row.kind,
        steps: row.steps,
      });
      const index = next.findIndex((i) => i.module.id === id);
      const enabled = old?.enabled ?? next[index]?.enabled ?? true;
      if (index >= 0) next.splice(index, 1);
      next.push({ module, enabled, source: row.id });
    }
    if (
      rows.length !== previous.size ||
      next.some((i) => i.source && previous.get(i.module.id) !== i)
    )
      store(next);
  }
  const available = (owner) => {
    const mode = owner && options.dimension?.(owner);
    return activeList().filter(
      (m) => m.active && (!mode || supported(m).includes(mode)),
    );
  };
  db.exec(
    "CREATE TABLE IF NOT EXISTS addon_previous(id TEXT PRIMARY KEY,version TEXT NOT NULL)",
  );
  function availableFor(m, owner) {
    return (
      options.allowed?.(m.id) !== false &&
      (!options.dimension || supported(m).includes(options.dimension(owner)))
    );
  }
  function rollback(m, event) {
    const items = list(),
      item = items.find((i) => i.module.id === m.id);
    if (!item || item.module.version !== m.version) return;
    const prev = db
      .prepare("SELECT version FROM addon_previous WHERE id=?")
      .get(m.id);
    if (prev) {
      item.module = JSON.parse(read.get(m.id, prev.version).body);
      store(items);
      db.prepare("DELETE FROM addon_previous WHERE id=?").run(m.id);
    } else {
      const blocked = new Set([m.id]);
      for (const row of items)
        if (
          blocked.has(row.module.id) ||
          Object.keys(row.module.requires).some((id) => blocked.has(id))
        ) {
          row.enabled = false;
          blocked.add(row.module.id);
        }
      store(items);
    }
    db.prepare(
      "INSERT INTO addon_trials(id,created,attempt,status,reason) VALUES(?,?,0,'failed',?)",
    ).run(
      m.id,
      Date.now(),
      event + (prev ? " 运行异常，已回退" : " 运行异常，已停用"),
    );
  }
  const engine = runtime(options.storage ?? db, available, settings, {
    ...options,
    rollback,
  });
  const sessions = interactionSessions(
    options.storage ?? db,
    available,
    (owner, activity) => {
      if (activity.winner) options.onActivityEnd?.(owner, activity);
      for (const loop of ["world", "character"])
        engine.fire(owner, "onActivity", loop, {}, { activity });
    },
  );
  if (options.storage)
    options.storage.exec(
      "CREATE TRIGGER IF NOT EXISTS clear_activity AFTER DELETE ON profiles BEGIN DELETE FROM activity_sessions WHERE owner=OLD.id; END; CREATE TRIGGER IF NOT EXISTS clear_activity_scores AFTER DELETE ON profiles BEGIN DELETE FROM activity_scores WHERE owner=OLD.id; END",
    );
  const presentation = new Set([
    "activity",
    "display",
    "asset",
    "publication",
    "live_adapter",
    "camera",
  ]);
  function discoverable(loop, owner) {
    return available(owner)
      .filter((m) =>
        m.entry === "extension"
          ? m.events.includes("invoke") && [loop, "shared"].includes(m.scope)
          : loop === "character" && !m.builtin && !presentation.has(m.entry),
      )
      .map((m) => ({
        id: m.id,
        title: m.name,
        usage: m.usage || m.description || m.name,
        keywords: m.keywords ?? [],
        native: false,
      }));
  }
  return {
    sessions,
    menu: menuRegistry(db, available),
    available,
    recoverTicks(owner, scene) {
      for (const { module, enabled } of list()) {
        if (
          !availableFor(module, owner) ||
          enabled ||
          module.entry !== "extension" ||
          !module.events.includes("onTick")
        )
          continue;
        const row = db
          .prepare(
            "SELECT status,reason FROM addon_trials WHERE id=? ORDER BY seq DESC LIMIT 1",
          )
          .get(module.id);
        if (
          row?.status !== "failed" ||
          !row.reason?.startsWith("onTick 运行异常，已停用")
        )
          continue;
        try {
          engine.replayTick(owner, module, scene);
          change({ id: module.id, enabled: true });
          db.prepare(
            "INSERT INTO addon_trials(id,created,attempt,status,reason) VALUES(?,?,0,'passed','计时事件回放通过，已恢复')",
          ).run(module.id, Date.now());
        } catch (e) {
          console.warn("[addon-probe]", module.id, e.message);
        }
      }
    },
    runtime: engine,
    discoverable,
    config(id, value) {
      const item = list().find((a) => a.module.id === id);
      check(item, "该功能尚未安装。");
      return value === undefined
        ? settings.read(item.module)
        : settings.save(item.module, value);
    },
    list,
    bindLearned,
    hasVersion: (id) =>
      !!db.prepare("SELECT 1 FROM addon_packages WHERE id=? LIMIT 1").get(id),

    change,
    enabled: (entry) => available().some((a) => a.entry === entry),
    camera() {
      const m = available().find((v) => v.entry === "camera");
      if (m) return { shots: m.shots, lead: m.lead, pairRange: m.pairRange };
    },
    info() {
      return {
        installed: activeList(),
      };
    },
    async skills(owner) {
      const skills = {};
      if (sessions.list(owner).length) skills.activity = activitySkill;
      for (const item of available(owner))
        if (item.builtin) {
          const skill = await loaders[item.entry]();
          skills[item.entry] = {
            ...skill,
            async run(ctx, call) {
              check(
                available(ctx.owner).some((m) => m.id === item.id),
                "该附加功能已停用。",
              );
              const deps = { ...item.requires };
              if (item.entry === "watch_video" && ctx.media?.video)
                delete deps["soulstage.runtime.ytdlp"];
              await prepare(deps);
              return skill.run(
                new Proxy(ctx, {
                  get(target, key) {
                    return key === "addon"
                      ? settings.context(item)
                      : target[key];
                  },
                }),
                call,
              );
            },
          };
        }
      return skills;
    },
    catalog(owner) {
      return available(owner)
        .filter(
          (m) =>
            !m.builtin &&
            !presentation.has(m.entry) &&
            (m.entry !== "extension" ||
              (m.events.includes("invoke") && m.scope !== "world")),
        )
        .map((m) => ({ id: m.id, kind: m.entry, title: m.name }));
    },
    async invoke(id, world, number, ctx, query) {
      const m = available(ctx.owner).find(
        (m) => m.id === id && !m.builtin && !presentation.has(m.entry),
      );
      if (!m) return { error: "该附加功能未启用" };
      await prepare(m.requires);
      if (m.entry === "extension")
        return engine.invoke(ctx.owner, id, query, "character", {
          ...world,
          items: ctx.interaction?.snapshot(ctx.owner)?.items,
        });
      const addon = settings.context(m);
      if (m.entry === "workflow")
        return runWorkflow(m.steps, ctx, query, addon);
      const args = inputs(world, number);
      return m.steps[0].op === "js"
        ? runCode("skill", m.steps[0].body, {
            ...args,
            general: addon.general,
            models: addon.models,
            config: addon.config,
            query: query ?? "",
          })
        : renderAnswer(execute(m.steps, args), addon, query);
    },
  };
}

function renderAnswer(result, addon, query) {
  if (result.answer)
    result.answer = expand(result.answer, {
      ...addon,
      query: query ?? "",
    }).slice(0, 340);
  return result;
}
