import { spawn } from "node:child_process";
import { once } from "node:events";
import { useTools } from "../runtimes/service.mjs";

export function destination(address, key) {
  let url;
  try {
    url = new URL(address);
  } catch {
    throw Error("请填写 B 站推流地址。");
  }
  if (
    !["rtmp:", "rtmps:"].includes(url.protocol) ||
    !/\.(bilibili\.com|bilivideo\.com|bilivideo\.cn|biliapi\.com)$/i.test(
      url.hostname,
    ) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["", "1935", "443"].includes(url.port) ||
    typeof key !== "string" ||
    !key.trim() ||
    key.length > 2048 ||
    /[\s#\\]/.test(key)
  )
    throw Error("请核对 B 站推流地址和串流密钥。");
  return url.href.replace(/\/+$/, "") + "/" + key.replace(/^\/+/, "");
}
export function encode(ffmpeg, url, onFailure) {
  const proc = spawn(
    ffmpeg,
    [
      "-nostdin",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "webm",
      "-i",
      "pipe:0",
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-vcodec",
      "libx264",
      "-preset",
      "veryfast",
      "-tune",
      "zerolatency",
      "-pix_fmt",
      "yuv420p",
      "-r",
      "30",
      "-g",
      "60",
      "-b:v",
      "4500k",
      "-maxrate",
      "5000k",
      "-bufsize",
      "9000k",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ar",
      "44100",
      "-f",
      "flv",
      url,
    ],
    { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] },
  );
  let closed = false,
    serial = 0,
    writing = false;
  function close() {
    if (closed) return;
    closed = true;
    proc.stdin.end();
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3000);
    timer.unref();
    proc.once("exit", () => clearTimeout(timer));
  }
  function fail() {
    if (!closed) {
      close();
      onFailure();
    }
  }
  proc.on("error", fail);
  proc.on("exit", fail);
  proc.stdin.on("error", fail);
  return {
    close,
    async write(index, data) {
      if (closed || writing || index !== serial)
        throw Error("推流已中断，请重新启动。");
      writing = true;
      try {
        if (!proc.stdin.write(data))
          await once(proc.stdin, "drain", {
            signal: AbortSignal.timeout(7000),
          });
        serial++;
      } catch {
        fail();
        throw Error("推流写入失败，请检查网络与推流设置。");
      } finally {
        writing = false;
      }
    },
  };
}
export async function encoderPath() {
  return (await useTools("stream")).ffmpeg;
}
