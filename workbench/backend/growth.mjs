export function growthApi(store, growth) {
  return async (req, res, next) => {
    const m = req.url.match(/^\/api\/profiles\/([a-f0-9-]{36})\/growth$/);
    if (!m) return next();
    const owner = m[1],
      send = (status, x) => {
        res.writeHead(status, {
          "content-type": "application/json",
          "cache-control": "no-store",
        });
        res.end(JSON.stringify(x));
      };
    if (!store.confirmed(owner)) return send(404, {});
    if (req.method === "GET") return send(200, growth.history(owner));
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, {});
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return send(413, {});
      }
      const input = JSON.parse(body);
      if (input.rollback || "switchTo" in input || input.checkpoint)
        return send(400, { error: "请在设置中管理基础能力。" });
      if (!growth.canStudy())
        return send(409, { error: "学习需要启用天理的自进化与管理模型。" });
      if (input.autonomous === true)
        void growth
          .autonomous(owner, AbortSignal.timeout(300000))
          .catch(() => {});
      else
        void growth
          .learn(owner, input, AbortSignal.timeout(240000))
          .catch(() => {});
      return send(200, growth.history(owner));
    } catch {
      return send(400, { error: "请检查学习主题、版本或正在进行的任务。" });
    }
  };
}
