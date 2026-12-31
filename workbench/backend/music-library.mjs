import { useTools } from "../../src/modules/runtimes/service.mjs";
import { execFile } from "node:child_process";
import { serveAudio } from "./audio.mjs";
import {
  libraryStore,
  normalize,
  limit,
} from "../../src/skills/music/library.mjs";
async function transcode(bytes) {
  const tag = bytes.toString("ascii", 0, 4);
  const format =
    tag === "OggS"
      ? "ogg"
      : tag === "fLaC"
        ? "flac"
        : tag === "RIFF"
          ? "wav"
          : bytes.toString("ascii", 4, 8) === "ftyp"
            ? "mov"
            : tag.startsWith("ID3") ||
                (bytes[0] === 255 && (bytes[1] & 224) === 224)
              ? "mp3"
              : null;
  if (!format) throw Error("invalid audio");
  const { ffmpeg } = await useTools("music");
  return new Promise((resolve, reject) => {
    const proc = execFile(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-protocol_whitelist",
        "pipe",
        "-f",
        format,
        "-i",
        "pipe:0",
        "-map",
        "0:a:0",
        "-map_metadata",
        "-1",
        "-vn",
        "-threads",
        "1",
        "-ac",
        "2",
        "-ar",
        "44100",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "160k",
        "-f",
        "mp3",
        "pipe:1",
      ],
      {
        windowsHide: true,
        encoding: "buffer",
        maxBuffer: 48 * 1024 * 1024,
        timeout: 65000,
      },
      (error, out) =>
        error || out.length < 512
          ? reject(Error("invalid audio"))
          : resolve(out),
    );
    proc.stdin.on("error", () => {});
    proc.stdin.end(bytes);
  });
}
export function musicLibrary(db) {
  const { list, save, find } = libraryStore(db, transcode);
  let active = 0;
  async function api(req, res, next) {
    const url = new URL(req.url, "http://localhost"),
      route = url.pathname;
    if (!route.startsWith("/api/music/")) return next();
    const send = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    const match = route.match(/^\/api\/music\/assets\/([0-9a-f]{64})$/);
    if (match && ["GET", "HEAD"].includes(req.method)) {
      const row = db
        .prepare("SELECT audio FROM music_assets WHERE id=?")
        .get(match[1]);
      if (!row) return send(404, {});
      return serveAudio(req, res, row.audio, "audio/mpeg");
    }
    if (route !== "/api/music/assets") return send(404, {});
    if (req.method === "GET") return send(200, list());
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, {});
    const title = url.searchParams.get("title")?.trim();
    if (!title || title.length > 160 || !normalize(title))
      return send(400, { error: "曲名无效。" });
    if (active >= 2)
      return send(429, { error: "正在处理其他音乐，请稍后再试。" });
    active++;
    try {
      const chunks = [];
      let n = 0;
      for await (const data of req) {
        if ((n += data.length) > limit) throw Error("too large");
        chunks.push(data);
      }
      return send(200, await save(title, Buffer.concat(chunks)));
    } catch (e) {
      return send(e.message === "too large" ? 413 : 422, {
        error:
          e.message === "too large"
            ? "单首音乐最多 48 MB。"
            : "无法读取音频，请检查文件格式。",
      });
    } finally {
      active--;
    }
  }
  return { api, find, list };
}
