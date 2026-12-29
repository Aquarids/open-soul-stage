import { checkedImage } from "../../src/adapters/models/images.mjs";
export function mediaInput(data) {
  if (typeof data === "string" && data.startsWith("data:video/mp4;base64,")) {
    if (data.length > 44739266) throw Error("invalid video");
    const payload = data.slice(22);
    if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(payload)) throw Error("invalid video");
    const bytes = Buffer.from(payload, "base64");
    if (
      bytes.length > 32 * 1024 * 1024 ||
      bytes.length < 48 ||
      bytes.toString("ascii", 4, 8) !== "ftyp"
    )
      throw Error("invalid video");
    return { kind: "video", data };
  }
  if (typeof data !== "string" || data.length > 11200000)
    throw Error("invalid media");
  if (data.startsWith("data:image/")) {
    checkedImage(data);
    return { kind: "sight", data };
  }
  const match = /^data:audio\/(wav|mpeg);base64,([a-z0-9+/=]+)$/i.exec(data);
  if (!match) throw Error("invalid media");
  const b = Buffer.from(match[2], "base64");
  if (
    b.length < 44 ||
    (match[1] === "wav"
      ? b.toString("ascii", 0, 4) !== "RIFF" ||
        b.toString("ascii", 8, 12) !== "WAVE"
      : !(
          b.toString("ascii", 0, 3) === "ID3" ||
          (b[0] === 255 && (b[1] & 224) === 224)
        ))
  )
    throw Error("invalid audio");
  return { kind: "hearing", data };
}
export function studioApi(studio, store, dressing) {
  return async (req, res, next) => {
    const match = req.url.match(
      /^\/api\/profiles\/([a-f0-9-]{36})\/studio(?:\/([a-f0-9-]{36}|original)\/(.+))?$/,
    );
    if (!match) return next();
    const [, owner, id, key] = match;
    function send(status, data, mime) {
      res.writeHead(status, {
        "Content-Type": mime || "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(mime ? data : JSON.stringify(data));
    }
    if (!store.confirmed(owner)) return send(404, {});
    if (req.method === "POST") {
      if (req.headers.origin !== "http://" + req.headers.host)
        return send(403, {});
      try {
        if (key === "align-feet")
          return send(200, { offset: await dressing.alignFeet(owner, id) });
        if (
          (key === "repair" || key === "recheck") &&
          studio.retry(owner, id, key)
        )
          return send(200, { ok: true });
        if (!id) {
          let raw = "";
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 8192) return send(413, {});
          }
          const input = JSON.parse(raw);
          const look = await studio.mix(owner, input.pieces, input.startFrom);
          return send(200, look);
        }
        if (key === "retry" && studio.retry(owner, id))
          return send(200, { ok: true });
        if (key === "equip") {
          studio.wear(owner, id === "original" ? null : id, true);
          return send(200, { ok: true });
        }
      } catch {}
      return send(409, {});
    }
    if (req.method !== "GET") return send(405, {});
    if (!id) return send(200, studio.catalog(owner));
    if (key === "attempts" && studio.store.get(owner, id))
      return send(200, studio.attempts(id));
    if (key === "clip") {
      const clip = studio.store.clip(owner, id);
      return clip ? send(200, clip) : send(404, {});
    }
    if (key === "reference" || key === "preview") {
      const img = studio.store.image(owner, id, key);
      return img ? send(200, img, "image/png") : send(404, {});
    }
    if (key.startsWith("files/")) {
      let path;
      try {
        path = decodeURIComponent(key.slice(6));
      } catch {
        return send(400, {});
      }
      const bytes =
        dressing?.cached(owner, id, path) ?? studio.store.file(owner, id, path);
      if (bytes)
        return send(
          200,
          bytes,
          path.endsWith(".png")
            ? "image/png"
            : path.endsWith(".json")
              ? "application/json"
              : "application/octet-stream",
        );
    }
    return send(404, {});
  };
}
