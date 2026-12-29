import { initialPackageVersion, packageRevision } from "../../version.mjs";
import { activityContract, checkActivity } from "./activity.mjs";
import { contract, replay } from "./extension.mjs";
import { readAddon, validId } from "./registry.mjs";
export function developer(db, evolution, workshop, install) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS addon_trials(seq INTEGER PRIMARY KEY,id TEXT,created INTEGER,attempt INTEGER,status TEXT,reason TEXT,candidate TEXT,trace TEXT)",
  );
  const record = db.prepare(
    "INSERT INTO addon_trials(id,created,attempt,status,reason,candidate,trace) VALUES(?,?,?,?,?,?,?)",
  );
  const busy = new Set();
  async function develop({
    id,
    goal,
    tests = [],
    scope = "character",
    attempts = 3,
    mode = "extension",
    assetId,
    draftOnly = false,
  }) {
    if (
      !["activity", "extension"].includes(mode) ||
      !validId(id) ||
      id.startsWith("soulstage.") ||
      typeof goal !== "string" ||
      !goal.trim() ||
      goal.length > 2000 ||
      !["character", "world", "shared"].includes(scope) ||
      !Array.isArray(tests) ||
      tests.length > 32 ||
      JSON.stringify(tests).length > 24000 ||
      !Number.isInteger(attempts) ||
      attempts < 1 ||
      attempts > 3
    )
      throw Error("请检查扩展需求和验收样例。");
    const interactive = mode === "activity";
    if (
      interactive &&
      (!validId(assetId) || assetId === id || assetId.startsWith("soulstage."))
    )
      throw Error("请指定独立的素材 ID");
    if (busy.has(id)) throw Error("该能力正在开发。");
    const old = workshop.list().find((x) => x.module.id === id)?.module;
    if (old && old.entry !== mode) throw Error("不能覆盖其他类型的功能。");
    const oldAsset =
      interactive &&
      workshop.list().find((x) => x.module.id === assetId)?.module;
    if (oldAsset && old?.asset !== assetId)
      throw Error("素材 ID 已被占用，请使用新 ID。");
    const version = old
      ? packageRevision(1, old.version)
      : initialPackageVersion;
    busy.add(id);
    let reason = "",
      candidate = interactive && old ? { activity: old, asset: oldAsset } : old;
    try {
      for (let attempt = 1; attempt <= attempts; attempt++) {
        const client = evolution.client();
        if (!client) throw Error("请启用天理自进化模型。");
        let trace = [];
        try {
          const output = await client.submit(
            interactive ? "develop_activity" : "develop_extension",
            [
              {
                role: "system",
                content:
                  (interactive ? activityContract : contract) +
                  "需要用户主动发起时可在技能的 menu 数组声明入口，最多8个。category 选 character 角色、interaction 互动、scene 场景、audio 声音。label 是简短按钮名，request 是发给角色的自然语言邀请，input 是可选的输入框提示。禁止使用系统指令、脚本、链接或自动执行。纯被动功能省略 menu。",
              },
              {
                role: "user",
                content: JSON.stringify({
                  id,
                  scope,
                  goal,
                  tests,
                  previous: candidate,
                  repair: reason,
                  request:
                    "实现需求，修复之前失败原因，返回完整可执行功能包字段，满足验收但不能针对测试值编码。",
                }),
              },
            ],
          );
          if (interactive) {
            candidate = output;
            const pack = { format: "SoulStage/addon/1", version };
            const asset = readAddon({
              ...output.asset,
              ...pack,
              id: assetId,
              entry: "asset",
            });
            const activity = readAddon({
              ...output.activity,
              ...pack,
              id,
              entry: "activity",
              asset: assetId,
              requires: { [assetId]: version },
            });
            trace = checkActivity(activity, tests);
            if (!evolution.client()) throw Error("自进化已关闭");
            if (
              workshop.list().find((x) => x.module.id === id)?.module
                .version !== old?.version ||
              workshop.list().find((x) => x.module.id === assetId)?.module
                .version !== oldAsset?.version
            )
              throw Error("开发期间版本发生变化");
            const modules = [asset, activity];
            const result = draftOnly
              ? { message: "互动与素材已通过回放" }
              : install({ modules });
            record.run(
              id,
              Date.now(),
              attempt,
              "passed",
              "",
              JSON.stringify(modules),
              JSON.stringify(trace),
            );
            return { ...result, attempt, trace, modules, id, version };
          }
          candidate = {
            ...output,
            format: "SoulStage/addon/1",
            entry: "extension",
            id,
            scope,
            version,
          };
          const spec = readAddon(candidate);
          trace = replay(spec, tests);
          if (!evolution.client()) throw Error("自进化已关闭");
          const current = workshop
            .list()
            .find((x) => x.module.id === id)?.module;
          if (current?.version !== old?.version)
            throw Error("开发期间版本发生变化");
          const result = install({ module: spec });
          record.run(
            id,
            Date.now(),
            attempt,
            "passed",
            "",
            JSON.stringify(spec),
            JSON.stringify(trace),
          );
          return { ...result, attempt, trace, id, version };
        } catch (e) {
          reason = String(e.message).slice(0, 360);
          record.run(
            id,
            Date.now(),
            attempt,
            "failed",
            reason,
            JSON.stringify(candidate ?? null),
            JSON.stringify(trace),
          );
          if (e.status || e.name === "TimeoutError" || !evolution.client())
            break;
        }
      }
      throw Error("天理制作未通过：" + reason);
    } finally {
      busy.delete(id);
    }
  }
  return {
    develop,
    busy,
    history: () =>
      db
        .prepare(
          "SELECT seq,id,created,attempt,status,reason FROM addon_trials ORDER BY seq DESC LIMIT 50",
        )
        .all(),
  };
}
