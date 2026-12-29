export function memoryApi(memory, store, world) {
  return async (req, res, next) => {
    const match = req.url.match(
      /^\/api\/profiles\/([a-f0-9-]{36})\/memory(?:\/(sleep|wake|search|quota))?$/,
    );
    if (!match) return next();
    const [, id, op] = match;
    const send = (code, data = {}) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    if (!store.confirmed(id)) return send(404);
    if (req.method === "GET" && !op) return send(200, memory.status(id));
    if (
      req.method !== "POST" ||
      !op ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403);
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2048) return send(413);
      }
      const data = JSON.parse(raw || "{}");
      if (op === "search") {
        if (
          typeof data.query !== "string" ||
          !data.query.trim() ||
          data.query.length > 160
        )
          return send(400);
        return send(200, { items: memory.recall(id, data.query.trim()) });
      }
      if (op === "sleep") void memory.sleep(id);
      if (op === "wake") {
        memory.wake(id);
        world?.touch(id);
      }
      if (op === "quota") memory.quota(id, data.value);
      return send(200, memory.status(id));
    } catch (e) {
      return send(
        e instanceof SyntaxError || e instanceof RangeError ? 400 : 500,
      );
    }
  };
}
