import { serveAudio } from "./audio.mjs";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { workbenchApi } from "./api.mjs";
const api = workbenchApi("data/soulstage.sqlite", process.env);
await api.initialize();
const types = {
  ".js": "text/javascript",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".css": "text/css",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
};
const dist = process.env.SOULSTAGE_DIST || "dist";
const secret = process.env.SOULSTAGE_DESKTOP_KEY;
const files = new Map(
  readdirSync(dist, { recursive: true })
    .filter((f) => types[extname(f)])
    .map((f) => ["/" + f.replaceAll("\\", "/"), readFileSync(join(dist, f))]),
);
if (secret) process.once("disconnect", () => process.exit(0));
const server = createServer((req, res) => {
  const host = req.headers.host;
  if (
    secret
      ? host !== "127.0.0.1:" + server.address().port ||
        req.headers["x-soulstage-key"] !== secret
      : !/^(127\.0\.0\.1|localhost):3322$/.test(host)
  ) {
    res.writeHead(403);
    return res.end();
  }
  const path = req.url.split("?")[0];
  if (path.startsWith("/api/")) {
    return api(req, res, () => {
      res.writeHead(404);
      res.end();
    });
  }
  const asset = path.startsWith("/assets/");
  const key = asset || files.has(path) ? path : "/index.html";
  const bytes = files.get(key);
  if (!bytes) {
    res.writeHead(404, { "Cache-Control": "no-store" });
    return res.end();
  }
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (extname(key) === ".mp3")
    return serveAudio(req, res, files.get(key), "audio/mpeg");
  res.writeHead(200, {
    "Content-Type": types[extname(key)],
    "Cache-Control": asset ? "public,max-age=31536000,immutable" : "no-store",
  });
  res.end(bytes);
});
server.listen(secret ? 0 : 3322, secret ? "127.0.0.1" : "0.0.0.0", () =>
  process.send?.({ port: server.address().port }),
);
