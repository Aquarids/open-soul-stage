import { extract } from "../../src/adapters/documents/extract.mjs";
import { summarize } from "../../src/modules/documents/summary.mjs";
const limit = 10 * 1024 * 1024;
export function documentApi(getClient) {
  let active = 0;
  return async (req, res, next) => {
    const match = req.url.match(
      /^\/api\/documents\/summary\/(txt|doc|docx|pdf)$/,
    );
    if (!match) return next();
    const send = (status, body) => {
      if (res.destroyed) return;
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(body));
    };
    const fail = (code, error) => send(code, { error });
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host ||
      req.headers["content-type"] !== "application/octet-stream"
    )
      return fail(403, "请求来源无效。");
    const client = getClient();
    if (!client) return fail(503, "请先在设置里配置「管理」模型。");
    if (active >= 2) return fail(429, "正在处理其他文档，请稍后再试。");
    if (Number(req.headers["content-length"]) > limit)
      return fail(413, "文件不能超过 10 MB。");
    active++;
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) return fail(413, "文件不能超过 10 MB。");
        chunks.push(chunk);
      }
      if (!size) return fail(400, "文件为空。");
      const text = await extract(match[1], Buffer.concat(chunks));
      if (!text) return fail(422, "没有提取到正文。扫描件请先进行文字识别。");
      if (Array.from(text).length > 60000)
        return fail(413, "正文超过 6 万字，请拆分后上传。");
      const name = decodeURIComponent(
        req.headers["x-character-name"] || "",
      ).slice(0, 24);
      try {
        const summary = await summarize(client, text, name, abort.signal);
        if (summary.length > 4000)
          return fail(422, "摘要过长，请缩短材料后重试。");
        send(200, { summary });
      } catch {
        return fail(502, "管理模型未能生成摘要。请检查配置后重试。");
      }
    } catch (e) {
      if (e.code === "RUNTIME_UNAVAILABLE") return fail(503, e.message);
      return fail(422, "无法读取文件，请检查文件格式、内容或加密状态。");
    } finally {
      active--;
    }
  };
}
