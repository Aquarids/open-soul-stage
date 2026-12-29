export function calendarApi(calendar, store) {
  return async (req, res, next) => {
    const match = req.url.match(/^\/api\/profiles\/([a-f0-9-]{36})\/calendar$/);
    if (!match) return next();
    const owner = match[1];
    const send = (code, data = {}) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    if (!store.confirmed(owner)) return send(404);
    const snapshot = () => calendar.read(owner, { list: true });
    if (req.method === "GET") return send(200, snapshot());
    if (
      !["POST", "DELETE"].includes(req.method) ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403);
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2048) return send(413);
      }
      const data = JSON.parse(body);
      if (req.method === "DELETE") calendar.remove(owner, data.label);
      else calendar.save(owner, data.label, data.kind, data.md);
      return send(200, snapshot());
    } catch {
      return send(400, { error: "请检查名称和月日。" });
    }
  };
}
