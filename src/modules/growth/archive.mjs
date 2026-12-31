import {
  platformVersion,
  packageRevision,
  checkPlatform,
  validVersion,
} from "../../version.mjs";
import { runtimeList } from "../runtimes/requirements.mjs";
import { supported } from "../world/dimensions.mjs";
import { capabilityList, isPolicy, policies } from "./capabilities.mjs";
import { gzipSync, gunzipSync } from "node:zlib";
import { validate } from "./program.mjs";
import { runtime } from "./checkpoints.mjs";
import { schemaVersion } from "../../adapters/persistence/schema.mjs";

export const archiveFormat = "SoulStage/checkpoint/1";
export const versionOf = (snapshot) =>
  snapshot?.trigger?.startsWith("release:")
    ? snapshot.trigger.slice(8)
    : packageRevision(snapshot?.id);
export function readManifest(value) {
  const {
    format,
    version,
    runtime: engine,
    database,
    extensions,
  } = value ?? {};
  if (format !== archiveFormat || engine !== runtime || !validVersion(version))
    throw Error("Checkpoint 格式或运行时不兼容。");
  checkPlatform(value.minPlatform);
  if (
    !Number.isInteger(database?.min) ||
    !Number.isInteger(database.max) ||
    database.min > schemaVersion ||
    database.max < schemaVersion
  )
    throw Error("该版本不支持当前数据库，原有能力与数据已保留。");
  if (!Array.isArray(extensions) || extensions.length > 120)
    throw Error("扩展列表无效。");
  const counts = new Map(),
    seen = new Set();
  const supportedKinds = new Set(capabilityList([]).map((c) => c.kind));
  if (value.requires) runtimeList(value.requires, true);
  const programs = extensions.map(
    ({ kind, title, steps, worlds, requires = value.requires ?? {} }) => {
      runtimeList(requires, true);
      if (!supportedKinds.has(kind))
        throw Error("该版本包含当前工作台不支持的基础能力，请升级工作台。");
      if (isPolicy(kind) && title !== policies[kind][1])
        throw Error("策略名称无效");
      const key = kind + "\n" + title;
      const count = (counts.get(kind) ?? 0) + 1;
      if (
        typeof title !== "string" ||
        !title.trim() ||
        title.length > 100 ||
        seen.has(key) ||
        count > 24 ||
        !Array.isArray(steps)
      )
        throw Error("扩展名称或数量无效。");
      seen.add(key);
      counts.set(kind, count);
      const program = validate(
        kind,
        [],
        steps.map((step, index) => ({ op: "insert", index, step })),
      );
      return {
        kind,
        title,
        steps: program,
        requires,
        ...(worlds ? { worlds: supported({ worlds }) } : {}),
      };
    },
  );
  return {
    format,
    version,
    runtime,
    database,
    extensions: programs,
  };
}
export function checkpointArchive(db) {
  const head = db
    .prepare(
      "SELECT id,trigger FROM evolution_snapshots JOIN evolution_head ON current=id",
    )
    .get();
  const extensions = db
    .prepare(
      "SELECT kind,title,steps,(SELECT deps FROM core_runtimes WHERE revision=evolution_versions.id) deps,(SELECT worlds FROM core_worlds WHERE revision=evolution_versions.id) worlds FROM evolution_versions WHERE status='active' AND kind NOT IN ('skill','workflow') ORDER BY id",
    )
    .all()
    .map(({ worlds, deps, ...r }) => ({
      ...(deps ? { requires: JSON.parse(deps) } : {}),
      ...r,
      steps: JSON.parse(r.steps),
      ...(worlds ? { worlds: JSON.parse(worlds) } : {}),
    }));
  const manifest = {
    format: archiveFormat,
    version: versionOf(head),
    minPlatform: platformVersion,
    runtime,
    database: { min: schemaVersion, max: schemaVersion },
    extensions,
  };
  return {
    version: manifest.version,
    bytes: gzipSync(JSON.stringify(manifest, null, 2)),
  };
}
export function decompressCheckpoint(bytes) {
  return JSON.parse(
    gunzipSync(bytes, { maxOutputLength: 2 * 1024 * 1024 }).toString("utf8"),
  );
}
