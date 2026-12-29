export function notebookApi(book, store) {
  return (req, res, next) => {
    const m = req.url.match(
      /^\/api\/profiles\/([a-f0-9-]{36})\/notes(?:\/([a-f0-9-]{36}))?$/,
    );
    if (!m) return next();
    const [, id, key] = m;
    const send = (code, value) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    if (!store.confirmed(id)) return send(404, {});
    if (
      req.method === "DELETE" &&
      key &&
      req.headers.origin === "http://" + req.headers.host
    ) {
      if (!book.cancel(id, key)) return send(409, {});
    } else if (req.method !== "GET" || key) return send(403, {});
    return send(200, { now: Date.now(), items: book.list(id) });
  };
}
