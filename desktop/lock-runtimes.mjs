import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.argv[2]);
const read = (file) => JSON.parse(readFileSync(resolve(root, file)));
const { runtimes } = read("catalog.json");
const result = {};
for (const { id, version, path } of runtimes) {
  const entry = read(path);
  if (
    !/^soulstage\.runtime\.[a-z0-9-]+$/.test(id) ||
    entry.id !== id ||
    entry.version !== version ||
    entry.format !== "SoulStage/runtime/1"
  )
    throw Error("无效运行时包 " + id);
  for (const target of Object.values(entry.targets)) {
    if (
      !target.url.startsWith("https://") ||
      !/^[0-9a-f]{64}$/.test(target.sha256) ||
      !target.entry.split("/").every((x) => /^[a-zA-Z0-9_][\w.+-]*$/.test(x))
    )
      throw Error(id);
  }
  const { name, description, requires, targets } = entry;
  result[id] = { version, name, description, requires, targets };
}
writeFileSync(
  new URL("../src/modules/runtimes/official.json", import.meta.url),
  JSON.stringify(result, null, 2) + "\n",
);
