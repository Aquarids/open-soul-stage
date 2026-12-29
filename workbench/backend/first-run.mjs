import { decompressCheckpoint } from "../../src/modules/growth/archive.mjs";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export function loadCode(growth, directory) {
  const file = join(directory, "base.checkpoint.json.gz");
  if (growth.initialized() || !existsSync(file)) return;
  try {
    growth.install(decompressCheckpoint(readFileSync(file)));
  } catch (error) {
    console.warn("[checkpoint] 基础补丁加载失败，使用内置流程", error.message);
  }
}
