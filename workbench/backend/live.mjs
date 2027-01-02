import { randomUUID } from "node:crypto";
import { serveAudio } from "./audio.mjs";
import { liveRoom, viewerHistory } from "../../src/modules/live/room.mjs";
import { connectBilibili } from "../../src/modules/live/bilibili.mjs";
import { clean, mockMessage } from "../../src/modules/live/adapter.mjs";
import {
  encode,
  encoderPath,
  destination,
} from "../../src/modules/live/push.mjs";

async function body(req, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw Error("提交内容过大。");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
export function liveApi({
  town,
  store,
  voices,
  worlds,
  growth,
  ready,
  env = process.env,
}) {
  const memory = viewerHistory(store.db);
  store.db.exec(
    "CREATE TABLE IF NOT EXISTS live_announcement(id INTEGER PRIMARY KEY CHECK(id=1), text TEXT NOT NULL)",
  );
  const announcement = store.db.prepare(
    "SELECT text FROM live_announcement WHERE id=1",
  );
  const publish = store.db.prepare(
    "INSERT OR REPLACE INTO live_announcement VALUES(1,?)",
  );
  let session,
    notice = "";
  const project = {
    appId: env.SOULSTAGE_BILIBILI_APP_ID?.trim(),
    key: env.SOULSTAGE_BILIBILI_ACCESS_KEY_ID?.trim(),
    secret: env.SOULSTAGE_BILIBILI_ACCESS_KEY_SECRET?.trim(),
  };
  const configured = !!(project.appId && project.key && project.secret);
  const plugin = () =>
    growth.workshop.available().find((m) => m.entry === "live_adapter");
  function roster() {
    const view = town.snapshot();
    return view.members.map((m) => {
      const who = JSON.parse(store.read(m.id)).identity;
      return {
        id: m.id,
        name: m.name,
        nickname: who.nickname,
        gender: who.gender,
        place: view.rooms.find((r) => r.id === m.room)?.name,
        time: view.time.local,
        weather: view.weather,
        season: view.nature?.season,
        activity: m.life?.activity?.title,
        asleep: m.asleep,
        busy: m.busy || m.responding,
      };
    });
  }
  function stop(message = "") {
    const s = session;
    if (!s) return;
    session = null;
    notice = message;
    clearInterval(s.timer);
    s.encoder?.close();
    s.abort.abort();
    s.room?.stop();
    void s.link?.stop();
  }
  const status = () => ({
    notice,
    announcement: announcement.get()?.text ?? "",
    connecting: !!session?.connecting,
    projectConfigured: configured,
    active: !!session,
    ready: ready(),
    adapter: plugin()?.name,
    ...(session
      ? {
          id: session.id,
          mode: session.mode,
          seconds: session.seconds,
          halfLife: session.halfLife,
          hosts: session.hosts,
          connection: session.connection,
          linked: !!session.link,
          pushing: !!session.encoder,
          ...session.room?.view(),
        }
      : {}),
  });
  function disconnect(s, reason = "") {
    const link = s.link;
    s.link = null;
    s.connecting = null;
    s.connection = "";
    s.room.setAudience([s.save, s.id]);
    if (reason) notice = reason;
    void link?.stop();
  }
  function timing({ seconds = 5, halfLife = 30 }) {
    if (
      !Number.isInteger(seconds) ||
      seconds < 1 ||
      seconds > 120 ||
      !Number.isInteger(halfLife) ||
      halfLife < 1 ||
      halfLife > 1440
    )
      throw Error("请检查弹幕窗口和权重半衰期。");
    return { seconds, halfLife };
  }
  async function connect(s, input) {
    if (s.link || s.connecting) throw Error("弹幕正在连接或已接入。");
    const item = plugin();
    if (!item) throw Error("请先安装并启用 B 站直播互动包。");
    const settings = timing(input);
    const auth = configured
      ? { ...project, code: input.credentials?.code }
      : (input.credentials ?? {});
    const attempt = Symbol();
    s.connecting = attempt;
    s.connection = "连接中";
    notice = "";
    const valid = () =>
      session === s &&
      (s.connecting === attempt || s.link?.attempt === attempt);
    try {
      const link = await connectBilibili(
        auth,
        item.adapter,
        (event) => {
          if (valid() && s.link) s.room.receive(event);
        },
        (state) => {
          if (valid()) s.connection = state;
        },
        (reason) => {
          if (valid()) disconnect(s, reason);
        },
      );
      if (
        !valid() ||
        worlds.current().id !== s.save ||
        plugin()?.version !== item.version
      ) {
        void link.stop();
        throw Error("导播或互动包已变化，请重新连接弹幕。");
      }
      s.link = { ...link, attempt, version: item.version };
      Object.assign(s, settings);
      s.room.setAudience(
        [s.save, item.adapter.protocol, link.room || s.id],
        memory,
        settings,
      );
    } finally {
      if (s.connecting === attempt) {
        s.connecting = null;
        if (!s.link) s.connection = "";
      }
    }
  }
  function start(input) {
    if (session) throw Error("已有直播会话。");
    const adapter = input.mode === "simulation" ? plugin()?.adapter : null;
    if (input.mode === "simulation" && !adapter)
      throw Error("模拟 B 站事件需要启用互动包。");
    if (!ready()) throw Error("请先测试管理模型和对话模型。");
    const { mode, hosts } = input;
    if (!["simulation", "broadcast"].includes(mode))
      throw Error("请选择导播模式。");
    const { seconds, halfLife } = timing(mode === "simulation" ? input : {});
    const all = roster();
    if (
      !Array.isArray(hosts) ||
      !hosts.length ||
      new Set(hosts).size !== hosts.length ||
      hosts.some((id) => !all.some((m) => m.id === id))
    )
      throw Error("请选择当前世界中的参播角色。");
    const save = worlds.current().id;
    const s = {
      mode,
      save,
      hosts,
      seconds,
      halfLife,
      adapter,
      abort: new AbortController(),
      last: Date.now(),
      id: randomUUID(),
      connection: mode === "simulation" ? "模拟直播间" : "",
    };
    let cast = all.filter((m) => hosts.includes(m.id));
    notice = "";
    s.room = liveRoom({
      hosts: () => cast,
      storyFor: town.liveStory,
      autonomousInterval: () =>
        worlds.shared.running ? worlds.shared.period * 1000 : 0,
      seconds,
      halfLife,
      scope: [save, s.id],
      enqueue: town.enqueueLive,
      policy: (id, v) => growth.policy(id, "live", v),
    });
    session = s;
    let refresh = 0;
    s.timer = setInterval(() => {
      try {
        if (Date.now() - s.last > 20000)
          return stop("导播页面已离线，直播连接已关闭。");
        if (worlds.current().id !== save) return stop("存档已切换。");
        if (Date.now() >= refresh) {
          refresh = Date.now() + 1500;
          if (s.mode === "simulation" && !plugin())
            return stop("模拟互动包已停用。");
          if (s.link && plugin()?.version !== s.link.version)
            disconnect(s, "弹幕互动包已变化，已断开弹幕。");
          cast = roster().filter((h) => hosts.includes(h.id));
          if (!cast.length) return stop("参播角色已离开世界。");
        }
        s.room.tick();
      } catch {
        stop("直播环境已变化，请检查角色与世界设置。");
      }
    }, 150);
    s.timer.unref();
  }
  return async function live(req, res, next) {
    const url = new URL(req.url, "http://localhost");
    const audio = url.pathname.match(/^\/api\/live\/audio\/(\d+)$/);
    if (!audio && !["/api/live", "/api/live/frame"].includes(url.pathname))
      return next();
    const send = (value, code = 200) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(value));
    };
    try {
      if (req.method === "GET" && audio) {
        const s = session,
          line = s?.room.view().playing;
        if (
          !line ||
          line.n !== Number(audio[1]) ||
          url.searchParams.get("session") !== s.id
        )
          return send({}, 404);
        const speak = voices.client({ id: line.actorId });
        if (!speak) return send({}, 404);
        if (s.audio?.n !== line.n) {
          const signal = AbortSignal.any([
            s.abort.signal,
            AbortSignal.timeout(16000),
          ]);
          s.audio = { n: line.n, clip: speak(line.text, signal) };
        }
        const clip = await s.audio.clip;
        if (session !== s || s.room.view().playing !== line)
          return send({}, 410);
        return serveAudio(req, res, clip.bytes, clip.mime);
      }
      if (req.method === "GET" && url.pathname === "/api/live")
        return send(status());
      if (
        req.method !== "POST" ||
        req.headers.origin !== "http://" + req.headers.host
      )
        return send({}, 403);
      const s = session;
      if (url.pathname === "/api/live/frame") {
        if (
          !s?.encoder ||
          url.searchParams.get("session") !== s.id ||
          !url.searchParams.has("seq") ||
          req.headers["content-type"] !== "video/webm"
        )
          return send({}, 409);
        const encoder = s.encoder;
        await encoder.write(
          Number(url.searchParams.get("seq")),
          await body(req, 8 * 1024 * 1024),
        );
        return send({ ok: true });
      }
      if (req.headers["content-type"] !== "application/json")
        return send({}, 415);
      const input = JSON.parse((await body(req, 8192)).toString());
      if (input.op === "announcement") {
        if (input.session !== s?.id)
          return send({ error: "直播会话已变化。" }, 409);
        if (typeof input.text !== "string") throw Error("请填写公告内容。");
        const text = input.text.replace(/\r\n?/g, "\n").trim();
        if (text.length > 72 || text.split("\n").length > 4)
          throw Error("公告最多 72 个字符，可手动分成 4 行。");
        publish.run(text);
      } else if (input.op === "start") start(input);
      else {
        if (!s || session !== s || input.session !== s.id)
          return send({ error: "直播会话已变化。" }, 409);
        s.last = Date.now();
        if (input.op === "stop") stop();
        else if (input.op === "connect" && s.mode === "broadcast")
          await connect(s, input);
        else if (input.op === "disconnect" && s.mode === "broadcast")
          disconnect(s);
        else if (input.op === "host") {
          const text = clean(input.text);
          if (!text || text.length > 80)
            throw Error("主播发言需填写 1 至 80 个字符。");
          s.room.receive({ type: "host", name: "主播", text, value: 0 });
          s.room.tick();
        } else if (input.op === "ack") s.room.ack(input.n);
        else if (input.op === "test" && s.mode === "simulation") {
          if (
            !Array.isArray(input.messages) ||
            !input.messages.length ||
            input.messages.length > 24
          )
            throw Error("请检查模拟事件。");
          const parsed = input.messages.map((v) =>
            mockMessage(s.adapter, v, randomUUID()),
          );
          for (const e of parsed) s.room.receive(e);
        } else if (
          input.op === "push" &&
          s.mode === "broadcast" &&
          !s.encoder
        ) {
          const url = destination(input.address, input.key);
          const bin = await encoderPath();
          if (session !== s || s.encoder) throw Error("推流会话已变化。");
          notice = "";
          s.encoder = encode(bin, url, () => {
            if (session === s) {
              s.encoder = null;
              notice = "推流中断，请检查 B 站地址、串流密钥和网络。";
            }
          });
        } else if (input.op === "unpush") {
          s.encoder?.close();
          s.encoder = null;
        } else if (input.op !== "pulse")
          throw Error("当前直播模式不支持此操作。");
      }
      return send(status());
    } catch (e) {
      const message = /^[\u4e00-\u9fff]|^B 站|^FFmpeg/.test(e.message)
        ? e.message
        : "直播请求未完成，请检查设置或网络。";
      return send({ error: message }, 400);
    }
  };
}
