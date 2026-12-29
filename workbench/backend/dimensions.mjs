import { interior } from "../../src/modules/world/interiors.mjs";
export function dimensionApi(store, space, growth, memory, worlds) {
  return async (req, res, next) => {
    const url = new URL(req.url, "http://localhost");
    const m = url.pathname.match(
      /^\/api\/profiles\/([a-f0-9-]{36})\/dimensions$/,
    );
    if (!m) return next();
    const id = m[1];
    function send(code, body) {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(body));
    }
    if (!store.confirmed(id)) return send(404, {});
    try {
      const info = () => {
        const data = space.info(id);
        const assets = store.db
          .prepare("select meta from market_assets")
          .all()
          .map((r) => JSON.parse(r.meta));
        const skins = assets
          .filter(
            (a) => a.type === "skin" && a.characterId === data.characterId,
          )
          .map(({ id, name, version, rigId, worlds }) => ({
            id,
            name,
            version,
            rigId,
            worlds,
          }));
        return {
          ...data,
          skins,
          other3: skins.find((a) => a.worlds[0] === "3d")?.id,
          other: assets.find(
            (a) =>
              a.type === "character" &&
              a.family &&
              a.family === data.family &&
              a.worlds?.[0] !== data.mode,
          )?.id,
          realm: worlds.context(),
        };
      };
      if (
        req.method === "GET" &&
        url.searchParams.has("sleepRoom") &&
        memory.sleeping(id)
      )
        return send(200, {
          scene:
            space.room(id) === "bedroom"
              ? space.render(id).scene
              : interior("bedroom"),
          model: null,
        });
      if (req.method === "GET" && url.searchParams.has("outfit")) {
        if (space.mode(id) !== "3d" || space.info(id).form !== "3d")
          return send(409, { error: "角色形象已切换" });
        const model = space.closet.render(id);
        if (!model?.wearing || model.wearing !== url.searchParams.get("outfit"))
          return send(409, { error: "穿搭已变更" });
        return send(200, {
          wearing: model.wearing,
          parts: model.parts.slice(model.bodyCount),
          pivots: model.pivots,
        });
      }
      if (req.method === "GET")
        return send(
          200,
          url.searchParams.has("render") ? space.render(id) : info(),
        );
      if (
        req.method !== "POST" ||
        req.headers.origin !== "http://" + req.headers.host
      )
        return send(403, {});
      if (memory.sleeping(id)) throw Error("请先唤醒角色");
      const session = growth.workshop.sessions.snapshot(id);
      if (session && !session.winner) throw Error("请先结束当前互动");
      if (url.searchParams.has("op")) {
        const op = url.searchParams.get("op"),
          uid = url.searchParams.get("uid");
        if (
          ![
            "approach",
            "sit",
            "stand",
            "pick_up",
            "put_down",
            "drink",
            "toggle",
          ].includes(op)
        )
          return send(400, {});
        const motion = space.operate(id, {
          op,
          uid,
          on: url.searchParams.has("on")
            ? url.searchParams.get("on") === "true"
            : undefined,
        });
        return send(200, { motion });
      }
      if (url.searchParams.has("form"))
        space.form(id, url.searchParams.get("form"));
      else if (url.searchParams.has("mode"))
        space.switchTo(id, url.searchParams.get("mode"));
      else if (space.mode(id) === "3d" && url.searchParams.has("target"))
        space.walk(id, url.searchParams.get("target"));
      else if (space.mode(id) === "3d" && url.searchParams.has("room"))
        space.move(id, url.searchParams.get("room"));
      else return send(400, {});
      send(200, info());
    } catch (e) {
      send(409, { error: e.message });
    }
  };
}
