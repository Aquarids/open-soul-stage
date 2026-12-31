import { createHash, createHmac, randomUUID } from "node:crypto";
import { inflateSync, brotliDecompressSync } from "node:zlib";
import { decodeMessage } from "./adapter.mjs";

export function packet(op, data = "") {
  const body = Buffer.from(data);
  const buf = Buffer.alloc(16 + body.length);
  buf.writeUInt32BE(buf.length);
  buf.writeUInt16BE(16, 4);
  buf.writeUInt16BE(1, 6);
  buf.writeUInt32BE(op, 8);
  buf.writeUInt32BE(1, 12);
  body.copy(buf, 16);
  return buf;
}
export function frames(buf, handle, depth = 0) {
  if (depth > 2 || buf.length > 8 * 1024 * 1024) throw Error("直播数据过大");
  for (let p = 0; p < buf.length;) {
    const length = buf.readUInt32BE(p),
      head = buf.readUInt16BE(p + 4),
      version = buf.readUInt16BE(p + 6),
      op = buf.readUInt32BE(p + 8);
    if (head < 16 || head > length || p + length > buf.length)
      throw Error("长连接数据不完整");
    const b = buf.subarray(p + head, p + length);
    if (version === 2 || version === 3) {
      const decode = version === 2 ? inflateSync : brotliDecompressSync;
      frames(
        decode(b, { maxOutputLength: 8 * 1024 * 1024 }),
        handle,
        depth + 1,
      );
    } else if (op === 5 || op === 8) {
      handle(
        op,
        JSON.parse(b.toString("utf8"), (_, v, ctx) =>
          typeof v === "number" &&
          Number.isInteger(v) &&
          !Number.isSafeInteger(v)
            ? ctx.source
            : v,
        ),
      );
    } else handle(op);
    p += length;
  }
}
export async function connectBilibili(
  { appId, key, secret, code },
  adapter,
  receive,
  update,
  ended,
  { request = fetch, Socket = WebSocket } = {},
) {
  if (
    !/^[1-9]\d{0,18}$/.test(appId) ||
    ![key, secret, code].every(
      (v) => typeof v === "string" && v.trim() && v.length <= 256,
    )
  )
    throw Error("请填写项目 ID、开发密钥及主播身份码。");
  const app_id = JSON.rawJSON(String(appId));
  async function post(path, args) {
    const body = JSON.stringify(args);
    const headers = {
      "x-bili-accesskeyid": key,
      "x-bili-content-md5": createHash("md5").update(body).digest("hex"),
      "x-bili-signature-method": "HMAC-SHA256",
      "x-bili-signature-nonce": randomUUID(),
      "x-bili-signature-version": "1.0",
      "x-bili-timestamp": String(Math.floor(Date.now() / 1000)),
    };
    const signature = createHmac("sha256", secret)
      .update(
        Object.keys(headers)
          .sort()
          .map((k) => k + ":" + headers[k])
          .join("\n"),
      )
      .digest("hex");
    const r = await request(
      "https://live-open.biliapi.com" + adapter.routes[path],
      {
        method: "POST",
        body,
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: {
          ...headers,
          Authorization: signature,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      },
    );
    if (!r.ok) throw Error("B 站接口 HTTP " + r.status);
    const result = await r.json();
    if (result.code !== 0)
      throw Error("B 站授权或会话错误 " + Number(result.code));
    return result.data;
  }
  const started = await post("start", { code, app_id });
  const game_id = started?.game_info?.game_id;
  if (!game_id) throw Error("B 站未返回会话信息。");
  const { wss_link, auth_body } = started.websocket_info ?? {};
  const links = (Array.isArray(wss_link) ? wss_link : []).filter((s) => {
    try {
      const u = new URL(s);
      return (
        u.protocol === "wss:" &&
        /\.(bilibili\.com|biliapi\.com|bilivideo\.com)$/.test(u.hostname)
      );
    } catch {
      return false;
    }
  });
  let closed = false,
    socket,
    reconnect,
    beat,
    project,
    attempt = 0,
    misses = 0,
    ack = 0;
  async function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(reconnect);
    clearInterval(beat);
    clearInterval(project);
    socket?.close();
    await post("end", { game_id, app_id }).catch(() => {});
  }
  function fail(message) {
    if (!closed) {
      void stop();
      ended(message);
    }
  }
  if (!links.length || !auth_body) {
    await stop();
    throw Error("B 站没有返回可用的直播长连接。");
  }
  function open() {
    if (closed) return;
    const ws = (socket = new Socket(links[attempt % links.length]));
    ws.binaryType = "arraybuffer";
    ack = Date.now();
    let authenticated = false;
    beat = setInterval(() => {
      if (Date.now() - ack > (authenticated ? 45000 : 15000)) ws.close();
      else if (authenticated && ws.readyState === 1) ws.send(packet(2, "{}"));
    }, adapter.heartbeat.socket * 1000);
    ws.onopen = () =>
      ws.send(
        packet(
          7,
          typeof auth_body === "string" ? auth_body : JSON.stringify(auth_body),
        ),
      );
    ws.onmessage = ({ data }) => {
      if (closed || socket !== ws) return;
      try {
        frames(Buffer.from(data), (op, value) => {
          if (op === 8) {
            if (value.code !== 0) return fail("B 站长连接认证失败");
            authenticated = true;
            attempt = 0;
            ack = Date.now();
            update("已连接");
          } else if (op === 3) ack = Date.now();
          else if (op === 5 && authenticated) {
            const event = decodeMessage(adapter, value);
            if (event?.type === "end") fail("直播已结束");
            else if (event) receive(event);
          }
        });
      } catch {
        update("收到无法识别的直播数据");
      }
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      clearInterval(beat);
      if (closed) return;
      if (++attempt > 6) return fail("直播连接已断开，请重新连接。");
      update("正在重连");
      reconnect = setTimeout(open, Math.min(15000, 1000 * 2 ** (attempt - 1)));
    };
  }
  project = setInterval(async () => {
    try {
      await post("heartbeat", { game_id });
      misses = 0;
    } catch {
      if (++misses >= 3) fail("B 站项目心跳异常，已停止连线。");
    }
  }, adapter.heartbeat.project * 1000);
  try {
    open();
  } catch {
    await stop();
    throw Error("无法建立 B 站长连接。");
  }
  return { stop, room: String(started.anchor_info?.room_id ?? "") };
}
