import { existsSync, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rename, rm, chmod, unlink } from "node:fs/promises";
import { join, dirname, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import releases from "./official.json" with { type: "json" };
import { builtins, runtimeList } from "./requirements.mjs";

const root = process.env.SOULSTAGE_RUNTIME_DIR;
const platform = process.platform + "-" + process.arch;
const system = {
  python: "python3",
  ffmpeg: "ffmpeg",
  ffprobe: "ffprobe",
  java: "java",
  psd2live: resolve("headless.jar"),
};
const pending = new Map(),
  failures = new Map();
const key = (id) => id.split(".").at(-1);
const target = (pkg) => pkg.targets[platform] ?? pkg.targets.any;
const folder = (id, pkg) => join(root, platform, key(id), pkg.version);
const ready = (id, pkg) =>
  !root ||
  (!!target(pkg) && existsSync(join(folder(id, pkg), target(pkg).entry)));
const unpack = promisify(execFile);
async function install(id, pkg) {
  const file = target(pkg);
  if (!file) throw Error("此平台暂无 " + pkg.name + " 运行环境");
  const final = folder(id, pkg);
  await mkdir(dirname(final), { recursive: true });
  const dir = await mkdtemp(final + ".partial-");
  try {
    const response = await fetch(file.url, {
      signal: AbortSignal.timeout(300000),
    });
    if (!response.ok || !response.body || !response.url.startsWith("https://"))
      throw Error("HTTP " + response.status);
    const hash = createHash("sha256");
    let size = 0;
    async function* verify(chunks) {
      for await (const chunk of chunks) {
        size += chunk.length;
        if (size > file.size) throw Error("文件长度异常");
        hash.update(chunk);
        yield chunk;
      }
      if (size !== file.size || hash.digest("hex") !== file.sha256)
        throw Error("发行文件校验失败");
    }
    const entry = join(dir, file.entry);
    const archive = join(dir, "bundle");
    const stream = createWriteStream(
      file.format === "archive" ? archive : entry,
      { flags: "wx" },
    );
    await pipeline(
      response.body,
      verify,
      ...(file.format === "gzip" ? [createGunzip()] : []),
      stream,
    );
    if (file.format === "archive") {
      const tar =
        process.platform === "win32"
          ? join(process.env.SystemRoot, "System32", "tar.exe")
          : "/usr/bin/tar";
      await unpack(tar, ["-xf", archive, "-C", dir], {
        windowsHide: true,
        timeout: 120000,
      });
      await unlink(archive);
    }
    await chmod(entry, file.format === "file" ? 0o644 : 0o755);
    try {
      await rename(dir, final);
    } catch (e) {
      if (!ready(id, pkg)) throw e;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
async function ensure(id, pkg) {
  if (!root) return system[key(id)];
  if (!ready(id, pkg)) {
    if (!pending.has(id)) {
      failures.delete(id);
      const task = install(id, pkg)
        .catch((e) => {
          const message =
            pkg.name +
            " 准备失败：" +
            e.message +
            "。请在创意工坊的运行环境中重试。";
          failures.set(id, message);
          throw Object.assign(Error(message), { code: "RUNTIME_UNAVAILABLE" });
        })
        .finally(() => pending.delete(id));
      pending.set(id, task);
    }
    await pending.get(id);
  }
  return join(folder(id, pkg), target(pkg).entry);
}
export async function prepare(requires) {
  const tools = {};
  for (const [id, pkg] of runtimeList(requires))
    tools[key(id)] = await ensure(id, pkg);
  return tools;
}
export function useTools(kind) {
  if (!Object.hasOwn(builtins, kind))
    throw Error("未声明运行环境的能力 " + kind);
  return prepare(builtins[kind]);
}
export function runtimeStatus() {
  return Object.entries(releases).map(([id, pkg]) => {
    const { name, description, version, requires } = pkg;
    const deps = runtimeList({ [id]: version });
    const available = [...deps].every(([k, v]) => ready(k, v));
    const error = [...deps.keys()].map((k) => failures.get(k)).find(Boolean);
    const loading = [...deps.keys()].some((k) => pending.has(k));
    return {
      id,
      name,
      description,
      version,
      requires,
      available,
      loading,
      error,
      bytes: [...deps].reduce(
        (total, [k, v]) => total + (ready(k, v) ? 0 : (target(v)?.size ?? 0)),
        0,
      ),
      system: !root,
    };
  });
}
export async function preparePackage(id, version) {
  const deps = { [id]: version };
  runtimeList(deps, true);
  await prepare(deps);
}
export function childEnv() {
  const { PATH, SystemRoot, TEMP, TMP, TMPDIR } = process.env;
  return {
    PATH,
    SystemRoot,
    TEMP,
    TMP,
    TMPDIR,
    LANG: "C.UTF-8",
    PYTHONUTF8: "1",
  };
}

export function warm(requires) {
  if (!root || !requires) return;
  for (const id of Object.keys(requires)) {
    const pkg = releases[id];
    if (!pkg || failures.has(id) || pending.has(id) || ready(id, pkg)) continue;
    void prepare({ [id]: requires[id] }).catch((e) =>
      console.warn("[runtime]", e.message),
    );
  }
}
