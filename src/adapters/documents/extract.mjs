import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { childEnv, useTools } from "../../modules/runtimes/service.mjs";
const parser = fileURLToPath(new URL("./extract.py", import.meta.url));
export async function extract(kind, bytes) {
  const office =
    ["doc", "pdf"].includes(kind) && !!process.env.SOULSTAGE_RUNTIME_DIR;
  const tools = await useTools(office ? "office" : "document");
  return new Promise((resolve, reject) => {
    const child = execFile(
      office ? tools.java : tools.python,
      office
        ? [
            "-Djava.awt.headless=true",
            "-Dfile.encoding=UTF-8",
            "-Xmx384m",
            "-jar",
            tools.documents,
            "--text",
            "--encoding=UTF-8",
            "-",
          ]
        : ["-I", parser, kind],
      {
        timeout: 15000,
        maxBuffer: 1024 * 1024,
        env: childEnv(),
        windowsHide: true,
      },
      (error, out) => {
        if (error) return reject(error);
        resolve(out.replace(/\r\n?/g, "\n").replaceAll("\f", "\n").trim());
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(bytes);
  });
}
