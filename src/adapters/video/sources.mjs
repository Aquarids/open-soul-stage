export function videoSource(input) {
  let u;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  if (
    !["http:", "https:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port
  )
    return null;
  const host = u.hostname.toLowerCase(),
    path = u.pathname;
  if (["www.bilibili.com", "m.bilibili.com", "bilibili.com"].includes(host)) {
    const id = path.match(/^\/video\/(BV[a-zA-Z0-9]{10}|av\d{1,16})\/?$/)?.[1];
    if (!id) return null;
    const part = u.searchParams.get("p");
    return (
      "https://www.bilibili.com/video/" +
      id +
      "/" +
      (/^[1-9]\d{0,3}$/.test(part) ? "?p=" + part : "")
    );
  }
  if (host === "b23.tv" && /^\/[a-zA-Z0-9]{4,20}\/?$/.test(path))
    return "https://b23.tv" + path;
  if (
    ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(
      host,
    )
  ) {
    const id =
      host === "youtu.be"
        ? path.slice(1)
        : path === "/watch"
          ? u.searchParams.get("v")
          : path.match(/^\/shorts\/([\w-]+)$/)?.[1];
    if (typeof id === "string" && /^[\w-]{11}$/.test(id))
      return "https://www.youtube.com/watch?v=" + id;
  }
  if (
    ["vimeo.com", "www.vimeo.com"].includes(host) &&
    /^\/\d{1,13}\/?$/.test(path)
  )
    return "https://vimeo.com/" + path.split("/")[1];
  return null;
}
export function sharedVideos(text) {
  const found = [];
  for (const token of String(text).match(
    /https?:\/\/[\w.\-/:?&=%#+~]+|\bBV[A-Za-z0-9]{10}\b/gi,
  ) ?? []) {
    const page = videoSource(
      token.startsWith("BV")
        ? "https://www.bilibili.com/video/" + token
        : token.replace(/[.]+$/, ""),
    );
    if (page && !found.includes(page)) found.push(page);
  }
  return found.slice(0, 4);
}
export async function resolvePage(page, signal) {
  const source = videoSource(page);
  if (!source) throw Error("unsupported");
  if (!source.startsWith("https://b23.tv/")) return source;
  const r = await fetch(source, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    redirect: "manual",
  });
  await r.body?.cancel();
  const target = videoSource(r.headers.get("location"));
  if (
    r.status < 300 ||
    r.status >= 400 ||
    !target?.startsWith("https://www.bilibili.com/video/")
  )
    throw Error("unsupported");
  return target;
}
