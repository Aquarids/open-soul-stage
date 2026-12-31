import releases from "./official.json" with { type: "json" };
import { compareVersions, validVersion } from "../../version.mjs";

export const isRuntime = (id) => id.startsWith("soulstage.runtime.");
export function runtimeList(requires = {}, only = false) {
  if (!requires || typeof requires !== "object" || Array.isArray(requires))
    throw Error("运行时依赖声明无效");
  const order = new Map(),
    active = new Set();
  function add(id, min) {
    const pkg = releases[id];
    if (!isRuntime(id) || !pkg || !validVersion(min))
      throw Error("不支持的运行环境或版本：" + id);
    if (compareVersions(pkg.version, min) < 0)
      throw Error(pkg.name + " 需要 " + min + " 或更高版本，请更新工作台。");
    if (active.has(id)) throw Error("运行环境依赖形成循环");
    if (order.has(id)) return;
    active.add(id);
    for (const [dep, v] of Object.entries(pkg.requires)) add(dep, v);
    active.delete(id);
    order.set(id, pkg);
  }
  for (const [id, min] of Object.entries(requires))
    if (only || isRuntime(id)) add(id, min);
  return order;
}
export function needs(...tools) {
  return Object.fromEntries(
    tools.map((k) => {
      const id = "soulstage.runtime." + k;
      return [id, releases[id].version];
    }),
  );
}
export const builtins = {
  model: needs("python"),
  rig: needs("psd2live"),
  production: needs("ffmpeg"),
  placement: needs("ffmpeg"),
  scene: needs("ffmpeg"),
  music: needs("ffmpeg"),
  stream: needs("ffmpeg"),
  document: needs("python"),
  office: needs("documents"),
  video: needs("python", "ffmpeg", "ffprobe"),
  remoteVideo: needs("ytdlp"),
};
