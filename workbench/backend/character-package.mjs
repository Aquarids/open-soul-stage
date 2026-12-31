import {
  writePackage,
  readPackage,
} from "../../src/adapters/persistence/character-package.mjs";

export function characterPackageApi(store, file, voice, memory) {
  let importing = false;
  return async (req, res, next) => {
    const m = req.url.match(
      /^\/api\/character-packages(?:\/([a-f0-9-]{36}))?$/,
    );
    if (!m) return next();
    const send = (code, data) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    if (req.method === "GET" && m[1]) {
      const profile = store.read(m[1]);
      if (!profile) return send(404, {});
      const name = (JSON.parse(profile).identity?.name || "未命名").replace(
        /[\\/:*?"<>|\r\n]/g,
        "-",
      );
      res.writeHead(200, {
        "Content-Disposition":
          "attachment; filename=character.soulstage; filename*=UTF-8''" +
          encodeURIComponent(name + ".soulstage"),
        "Content-Type": "application/octet-stream",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      try {
        await writePackage(file, m[1], res);
      } catch (e) {
        console.warn("[character-package] export", e.code || e.name);
        res.destroy();
      }
      return;
    }
    if (
      req.method !== "POST" ||
      m[1] ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, {});
    if (importing) return send(409, { error: "已有角色包正在导入。" });
    importing = true;
    try {
      const result = await readPackage(store.db, req, voice.binding());
      void memory.resume();
      return send(201, result);
    } catch (e) {
      console.warn("[character-package] import", e.code || e.name);
      if (!res.destroyed)
        send(400, {
          error: e.message.startsWith("角色素材")
            ? e.message
            : "角色包不完整、格式不兼容或校验失败，未写入角色。",
        });
    } finally {
      importing = false;
    }
  };
}
