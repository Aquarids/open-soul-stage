import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
function run(bytes, pack) {
  return new Promise((resolve, reject) => {
    const proc = execFile(
      "python3",
      [
        "-I",
        fileURLToPath(new URL("./package.py", import.meta.url)),
        pack ? "pack" : "unpack",
      ],
      {
        timeout: 18000,
        encoding: "buffer",
        maxBuffer: 150 * 1024 * 1024,
        env: { PATH: process.env.PATH },
      },
      (err, out) => {
        if (err)
          return reject(
            Error(
              "请上传含单个 model3.json、完整 moc3、PNG 纹理及引用文件的 ZIP。",
            ),
          );
        if (pack) return resolve(out);
        try {
          resolve(JSON.parse(out));
        } catch {
          reject(Error("模型包读取失败。"));
        }
      },
    );
    proc.stdin.on("error", () => {});
    proc.stdin.end(bytes);
  });
}
export const unpack = (bytes) => run(bytes, false);
export const packModel = (entry, files) =>
  run(Buffer.from(JSON.stringify({ entry, files })), true);
