import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
const parser = fileURLToPath(new URL("./extract.py", import.meta.url));
export function extract(kind, bytes) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "python3",
      ["-I", parser, kind],
      {
        timeout: 15000,
        maxBuffer: 1024 * 1024,
        env: { PATH: process.env.PATH, LANG: "C.UTF-8" },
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
