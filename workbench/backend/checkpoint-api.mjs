import { capabilityList } from "../../src/modules/growth/capabilities.mjs";
import { decompressCheckpoint } from "../../src/modules/growth/archive.mjs";
import { schemaVersion } from "../../src/adapters/persistence/schema.mjs";

export function checkpointApi(growth) {
  function history() {
    const state = growth.history();
    return {
      ...state,
      capabilities: capabilityList(state.versions),
      initializationSource: growth.coreSource("initialization"),
      narrativeSource: growth.coreSource("narrative"),
      cognitionSource: growth.coreSource("cognition"),
      restSource: growth.coreSource("rest"),
      versions: state.versions.filter(
        (v) => !["skill", "workflow"].includes(v.kind),
      ),
      schemaVersion,
    };
  }
  return async (req, res, next) => {
    if (!["/api/checkpoints", "/api/checkpoints/package"].includes(req.url))
      return next();
    const archive = req.url.endsWith("/package");
    const send = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    if (req.method === "GET") {
      if (!archive) return send(200, history());
      const { bytes, version } = growth.archive();
      res.writeHead(200, {
        "Content-Type": "application/gzip",
        "Content-Disposition":
          'attachment; filename="soulstage-' + version + '.checkpoint.json.gz"',
        "Cache-Control": "no-store",
      });
      return res.end(bytes);
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, {});
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2 * 1024 * 1024)
          return send(413, { error: "基础能力文件超过 2 MB。" });
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (archive)
        return send(200, growth.install(decompressCheckpoint(bytes)));
      const input = JSON.parse(bytes.toString());
      if (Object.hasOwn(input, "reviseInitialization"))
        await growth.reviseCore("initialization", input.reviseInitialization);
      else if (Object.hasOwn(input, "reviseNarrative"))
        await growth.reviseCore("narrative", input.reviseNarrative);
      else if (Object.hasOwn(input, "reviseCognition"))
        await growth.reviseCore("cognition", input.reviseCognition);
      else if (Object.hasOwn(input, "reviseRest"))
        await growth.reviseCore("rest", input.reviseRest);
      else if (Object.hasOwn(input, "switchTo"))
        growth.switchTo(input.switchTo);
      else if (input.rollback) growth.rollback(input.rollback);
      else if (input.checkpoint) growth.checkpoint(input.checkpoint);
      else return send(400, { error: "请选择代码版本。" });
      return send(200, history());
    } catch (e) {
      return send(400, {
        error:
          /^Checkpoint |^该版本|^自进化|^请填写|^补丁|^检索|^能力超出|^正在学习/.test(
            e.message,
          )
            ? e.message
            : archive
              ? "基础能力文件无效或包含不支持的扩展，当前版本未改变。"
              : "无法切换或保存代码版本。",
      });
    }
  };
}
