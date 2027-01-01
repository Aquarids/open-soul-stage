import { build, Platform, Arch } from "electron-builder";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { platformVersion } from "../src/version.mjs";

const project = dirname(fileURLToPath(import.meta.url)),
  root = dirname(project);
const require = createRequire(import.meta.url);
const dev = process.argv[2] === "dev";
const target = dev ? process.platform : process.argv[2] || process.platform;
const arch = process.argv[3] || (target === "win32" ? "x64" : process.arch);
const windows = target === "win32";
if (!["darwin-arm64", "darwin-x64", "win32-x64"].includes(target + "-" + arch))
  throw Error("支持 Windows x64、macOS arm64 和 macOS x64。");
if (!windows && process.platform !== "darwin")
  throw Error("请在 macOS 上制作 DMG。");
const work = join(root, "tmp");
mkdirSync(work, { recursive: true });
const stage = mkdtempSync(join(work, "package-"));
const engine = join(stage, "engine");
function call(cmd, args, cwd, env = {}) {
  const result = spawnSync(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(cmd + " " + args[0] + " 失败");
}
function npm(args, cwd) {
  call(process.execPath, [process.env.npm_execpath, ...args], cwd);
}
function copy(folder) {
  cpSync(join(root, folder), join(engine, folder), {
    recursive: true,
    filter: (path) =>
      ![".DS_Store", "node_modules", "__pycache__"].includes(basename(path)) &&
      !basename(path).startsWith(".env"),
  });
}
try {
  for (const part of ["src", "workbench/backend", "workbench/avatar-worker"])
    copy(part);
  for (const name of [
    "src/skills/time",
    "src/modules/growth",
    "workbench/avatar-worker",
  ])
    npm(
      [
        "ci",
        "--no-fund",
        "--no-audit",
        "--omit=dev",
        "--ignore-scripts",
        "--os=" + target,
        "--cpu=" + arch,
      ],
      join(engine, name),
    );
  if (
    !existsSync(
      join(
        engine,
        "workbench/avatar-worker/node_modules/@napi-rs/canvas-" +
          target +
          "-" +
          arch +
          (windows ? "-msvc" : ""),
      ),
    )
  )
    throw Error("缺少目标平台的角色渲染组件。");
  copy("workbench/frontend");
  const ui = join(engine, "workbench/frontend");
  npm(["ci", "--no-fund", "--no-audit"], ui);
  npm(
    ["run", "build", "--", "--outDir", join(engine, "dist"), "--emptyOutDir"],
    ui,
  );
  rmSync(ui, { recursive: true, force: true });
  if (dev)
    call(require("electron"), [project], project, {
      SOULSTAGE_DEV_ENGINE: engine,
    });
  else {
    const pkg = JSON.parse(readFileSync(join(project, "package.json")));
    if (pkg.version !== platformVersion)
      throw Error("桌面版与工作台版本不一致。");
    const icon = join(engine, "dist/soulstage.png");
    const platform = windows ? Platform.WINDOWS : Platform.MAC;
    const targets = platform.createTarget(
      windows ? ["nsis", "portable"] : ["dmg"],
      Arch[arch],
    );
    const localSign =
      !windows && !process.env.CSC_LINK && !process.env.CSC_NAME;
    const files = await build({
      projectDir: project,
      targets,
      publish: "never",
      config: {
        appId: "io.github.aquarids.soulstage",
        productName: "SoulStage",
        electronVersion: pkg.devDependencies.electron,
        electronDist: process.env.SOULSTAGE_ELECTRON_DIST,
        files: ["main.cjs", "package.json"],
        directories: { output: join(stage, "release") },
        afterPack: async (ctx) => {
          const dest = windows
            ? "resources"
            : "SoulStage.app/Contents/Resources";
          cpSync(engine, join(ctx.appOutDir, dest, "engine"), {
            recursive: true,
          });
          if (localSign)
            call(
              "/usr/bin/codesign",
              [
                "--force",
                "--deep",
                "--sign",
                "-",
                "--timestamp=none",
                join(ctx.appOutDir, "SoulStage.app"),
              ],
              ctx.appOutDir,
            );
        },
        npmRebuild: false,
        mac: {
          icon,
          identity: localSign ? null : process.env.CSC_NAME,
          category: "public.app-category.entertainment",
          extendInfo: {
            NSMicrophoneUsageDescription:
              "按住说话或开启自由麦时，将你的语音转为聊天文字。",
          },
          artifactName: "SoulStage-${version}-mac-${arch}.${ext}",
        },
        win: { icon },
        nsis: {
          oneClick: false,
          perMachine: false,
          allowElevation: false,
          include: join(project, "install-mode.nsh"),
          allowToChangeInstallationDirectory: true,
          artifactName: "SoulStage-Setup-${version}-${arch}.${ext}",
        },
        portable: {
          artifactName: "SoulStage-Portable-${version}-${arch}.${ext}",
        },
      },
    });
    const out = join(root, "artifacts/desktop");
    mkdirSync(out, { recursive: true });
    const installers = files.filter((f) => /\.(exe|dmg)$/.test(f));
    if (installers.length !== (windows ? 2 : 1)) throw Error("缺少安装文件");
    for (const file of installers) cpSync(file, join(out, basename(file)));
    console.log("SoulStage ·", out);
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
