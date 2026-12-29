import { randomUUID } from "node:crypto";

export function characterVoice(store, speech, running, onConfirm, initialize) {
  const model = store.db.prepare(
    "SELECT version FROM avatar_models WHERE profile=?",
  );
  function client(profile) {
    const saved = store.voice(profile.id);
    if (!saved?.confirmed) return null;
    const [provider, host] = JSON.parse(saved.binding);
    const [current, url] = JSON.parse(speech.binding() || "[]");
    if (!current || provider === "text") return null;
    if (provider !== current || (host && host !== url))
      return async () => {
        throw Error("voice provider changed");
      };
    const design = JSON.parse(saved.design);
    return speech.client(
      design.transcript ? { ...design, audio: saved.audio } : design,
    );
  }
  async function api(req, res, next) {
    const match = req.url.match(
      /^\/api\/avatars\/([a-f0-9-]{36})\/voice(?:\/(preview|confirm|audio|text))?$/,
    );
    if (!match) return next();
    const [, id, action] = match;
    const send = (code, data) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    const fail = (code, error) => send(code, { error });
    const doc = store.read(id);
    if (!doc) return fail(404, "没有找到角色。");
    const profile = JSON.parse(doc);
    const version = model.get(id)?.version;
    const saved = store.voice(id);
    const binding = speech.binding();
    const valid =
      saved && saved.version === version && saved.binding === binding;
    const status = () => ({
      done: profile.done,
      model: !!version,
      confirmed: !!saved?.confirmed,
      configured: !!binding,
      autoPreview: initialize?.("voice", profile).voice !== "text",
      token: valid ? saved.token : null,
      running: running.has(id),
    });
    if (req.method === "GET") {
      if (!action) return send(200, status());
      if (
        action === "audio" &&
        valid &&
        req.headers["if-match"] === saved.token
      ) {
        res.writeHead(200, {
          "Content-Type": saved.mime,
          "Cache-Control": "no-store",
        });
        return res.end(saved.audio);
      }
      return fail(404, "试听已更新，请刷新。");
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host ||
      !["confirm", "preview", "text"].includes(action)
    )
      return fail(403, "请求来源无效。");
    if (saved?.confirmed) return fail(409, "角色已确认。");
    if (!profile.done || !version || running.has(id))
      return fail(409, "请等形象制作完成。");
    if (action === "text") {
      const token = randomUUID();
      store.saveVoice(id, token, version, JSON.stringify(["text"]), 0, {
        design: {},
        mime: "application/octet-stream",
        bytes: Buffer.alloc(0),
      });
      store.confirmVoice(id, token);
      void onConfirm?.(id);
      return send(200, { confirmed: true });
    }
    if (!binding) return fail(409, "请先配置配音模型。");
    if (action === "confirm") {
      if (
        !valid ||
        req.headers["if-match"] !== saved.token ||
        !store.confirmVoice(id, saved.token)
      )
        return fail(409, "音色或形象已更新，请重新试听。");
      void onConfirm?.(id);
      return send(200, { confirmed: true });
    }
    if (valid && !req.headers["if-match"]) return send(200, status());
    if (
      req.headers["if-match"] &&
      (!valid || req.headers["if-match"] !== saved.token)
    )
      return fail(409, "试听已更新，请刷新。");
    running.set(id, "voice");
    try {
      const take = valid ? saved.take + 1 : 0;
      const candidate = await speech.preview(profile, take);
      if (
        store.read(id) !== doc ||
        model.get(id)?.version !== version ||
        binding !== speech.binding()
      )
        return fail(409, "设定已更新，请重新生成。");
      const token = randomUUID();
      store.saveVoice(id, token, version, binding, take, candidate);
      return send(200, { token });
    } catch (e) {
      return fail(
        502,
        "生成试听失败" +
          (e.status ? "（HTTP " + e.status + "）" : "") +
          "，请检查配音模型和音色设计权限。",
      );
    } finally {
      running.delete(id);
    }
  }
  return { api, client };
}
